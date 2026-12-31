#!/usr/bin/env node
// One clip of how the ship, the rope and the camera feel, flown the same way every time.
//
//   node scripts/capture-feel-route.mjs --rev=<commit> --label=before
//   node scripts/capture-feel-route.mjs --rev=<commit> --label=after     (also joins the two)
//   node scripts/capture-feel-route.mjs --side-by-side                   (joins them again, no boot)
//
// It serves that commit's own code, starts an Adventure in empty space with a throwaway save drawer,
// flies the ten steps below with real key presses, and writes to .devshots/feel-route/<label>/:
// <label>.mp4, stills/, numbers.txt, report.json and trace.ndjson. It takes the shared game lock
// itself, opens no window, and gives up after ten minutes. It gives no verdict.
//
// The pilot decides from what the game shows, so the same route fits a build with other speeds.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const speedOf = (b) => Math.hypot(b.vx, b.vz);

// ---------------------------------------------------------------------------------------------
// The pilot. It reads one snapshot per picture and answers with the keys that should be down.
// Nothing here knows about a browser: the test flies it against a fake game.
//
// snapshot: { t, ship: {x,z,vx,vz,rot}, rope: <id on the rope> | null, view,
//             bodies: { <name>: {id,x,z,vx,vz,drawn,inView} }, trouble: <text> | null }
//   t       game seconds
//   inView  the body will still be on the screen a moment from now
// answer:   { keys: Set, aim: <body name> | null, place: <body to add> | null, step, notes, lag, done, error }
//   notes   what happened and when, for the stills and the numbers
//   lag     seconds from a snapshot to the game answering a key pressed because of it

/** What each roping step catches. Mass in tonnes, distances in world units. */
export const LOADS = Object.freeze({
  crate: { name: 'crate', kind: 'crate', mass: 10, radius: 7, ahead: 430, beside: 80 },
  heavy: { name: 'heavy', kind: 'wreck', mass: 150, radius: 14, ahead: 430, beside: 80 },
  wreck: { name: 'wreck', kind: 'wreck', mass: 35, radius: 10, ahead: 560, beside: 80 },
  spare: { name: 'spare', kind: 'wreck', mass: 35, radius: 10, ahead: 430, beside: 80 },
  // Closer in, because the third-person picture is narrow.
  chase: { name: 'chase', kind: 'crate', mass: 10, radius: 7, ahead: 330, beside: 40 },
});
const ROCK = Object.freeze({ away: 350, body: Object.freeze({ name: 'rock', kind: 'rock', mass: 4000, radius: 40 }) });
const ROCK_ASIDE = 0.5;
const MOVING = 60; // slower than this the ship has no course to judge a pass by

export const STEPS = Object.freeze([
  { id: 'rest', title: 'Hands off' },
  { id: 'cruise', title: 'W to cruise and hold' },
  { id: 'slalom', title: 'Slalom: D, A, D' },
  { id: 'boost', title: 'Shift 1.5 s, let go, keep W' },
  { id: 'corner', title: 'Boosted corner, then X to a stop' },
  { id: 'crate', title: '10 t crate: catch, one and a half laps, let go' },
  { id: 'heavy', title: '150 t wreck: the same again' },
  { id: 'throw', title: '35 t wreck with Shift, let go at a rock' },
  { id: 'tap', title: 'F and F again, no turn' },
  { id: 'chase', title: 'Third person: slalom, catch, swing' },
]);

export function createPilot() {
  const keys = new Set();
  const answer = { keys, aim: null, place: null, step: null, notes: [], lag: 0.05, done: false, error: null };
  let s = null;
  let turned = 0; let lastRot = null; let frame = 1 / 60; let lastT = null;
  const lags = [];
  let swung = null; // the swing under way

  const note = (what, facts = {}) => answer.notes.push({ t: s.t, step: answer.step, what, ...facts });
  const hold = (...codes) => { keys.clear(); for (const code of codes) keys.add(code); };
  function* until(what, test, within) {
    const from = s.t;
    while (!test()) {
      if (s.t - from > within) throw new Error(`waited ${within} s of game time for ${what}`);
      yield;
    }
  }
  function* forSeconds(seconds) {
    const from = s.t;
    yield* until(`${seconds} s to pass`, () => s.t - from >= seconds, seconds + 1);
  }
  function* turn(code, degrees, within = 6) {
    const from = turned;
    yield* until(`${code} to turn the nose ${degrees} degrees`, () => Math.abs(turned - from) * DEG >= degrees, within);
  }
  // Nose to the top of the picture. A load passed on the A side then crosses the wide way of the glass, clear
  // of the panels on the right, and is still on it at the closest point whatever heading the last step left.
  function* faceUp() {
    const off = () => wrap(Math.PI / 2 - s.ship.rot);
    for (let tries = 0; tries < 3 && Math.abs(off()) > 0.15; tries++) {
      const way = Math.sign(off());
      let last = s.ship.rot;
      hold(way > 0 ? 'KeyD' : 'KeyA');
      yield* until('the nose to come round for the next pass', () => {
        const spin = wrap(s.ship.rot - last) / frame;
        last = s.ship.rot;
        return off() * way <= Math.max(0, spin * way) * (answer.lag + 0.05); // it turns on until the key is heard up
      }, 6);
      hold();
      yield* forSeconds(0.3);
    }
  }
  function* stop(next = 'pass') {
    hold('KeyX');
    yield* until('X to stop the ship', () => speedOf(s.ship) < 5, 14);
    if (next === 'pass') yield* faceUp();
    yield* forSeconds(0.7); // a beat of stillness between two passes
  }

  // W from a standstill. The wait until the ship answers is also the measure of the key's own delay.
  function* go() {
    const from = s.t, { vx, vz } = s.ship;
    hold('KeyW');
    yield* until('W to move the ship', () => Math.hypot(s.ship.vx - vx, s.ship.vz - vz) > 0.5, 3);
    // The answer shows a rules tick after the key lands, then waits for the next picture. Take the average of both.
    lags.push(s.t - from - (frame + 1 / 60) / 2);
    lags.sort((a, b) => a - b);
    answer.lag = Math.max(0, lags[lags.length >> 1]);
  }

  function load(name) {
    if (!s.bodies[name]) throw new Error(`the ${name} is gone from the game`);
    return s.bodies[name];
  }
  // How the ship is passing a body: how far is still to go along its course before the closest point.
  function pass(name) {
    const { ship } = s, body = load(name);
    const vx = ship.vx - body.vx, vz = ship.vz - body.vz, v = Math.hypot(vx, vz);
    return { v, toGo: v > 0 ? ((body.x - ship.x) * vx + (body.z - ship.z) * vz) / v : Infinity };
  }
  // Put a body ahead and off to the side A turns toward, so holding course flies past it.
  function* putAhead({ ahead, beside, ...spec }) {
    const { x, z, vx, vz, rot } = s.ship, course = speedOf(s.ship) > MOVING ? Math.atan2(vz, vx) : rot;
    const c = Math.cos(course), n = Math.sin(course);
    yield* put({ ...spec, x: x + c * ahead + n * beside, z: z + n * ahead - c * beside });
  }
  function* put(spec) {
    answer.place = spec;
    yield;
    answer.place = null;
    yield* until(`the ${spec.name} to appear`, () => s.bodies[spec.name], 6);
    // A body with no picture yet is a poor thing to film, but some are drawn in batches and never say so.
    const from = s.t;
    yield* until('its picture', () => load(spec.name).drawn || s.t - from > 1.5, 3);
  }
  // F at the closest point: pressed on the picture nearest to it once the key's own delay is counted.
  // In third person the body can slide out of the picture first, and then the last look at it is the moment.
  function* catchAtClosest(name) {
    let seen = false;
    answer.aim = name;
    yield* until(`the closest pass of the ${name}`, () => {
      const { v, toGo } = pass(name), { inView } = load(name);
      const leaving = seen && !inView;
      seen ||= inView;
      return v > MOVING && (leaving || toGo <= v * (answer.lag + frame / 2));
    }, 9);
    const speed = speedOf(s.ship);
    let presses = 0;
    while (s.rope == null) {
      if (++presses > 3) throw new Error(`F was pressed three times and never caught the ${name}`);
      keys.add('KeyF');
      const from = s.t;
      yield* until('the rope', () => s.rope != null || s.t - from > 0.5, 2);
      keys.delete('KeyF');
      if (s.rope == null) yield* forSeconds(0.1);
    }
    if (s.rope !== load(name).id) throw new Error(`F caught body ${s.rope}, not the ${name}`);
    const { ship } = s, body = load(name);
    note('catch', { name, presses, speed, past: -pass(name).toGo, line: Math.hypot(body.x - ship.x, body.z - ship.z) });
    answer.aim = null;
    swung = { name, laps: 0, from: s.t };
  }
  function* letGo() {
    const speed = speedOf(s.ship);
    keys.add('KeyF');
    yield* until('F to let go', () => s.rope == null, 1.5);
    keys.delete('KeyF');
    note('let go', { name: swung.name, laps: swung.laps, seconds: s.t - swung.from, speedBefore: speed,
      speed: speedOf(s.ship), load: speedOf(load(swung.name)) });
  }
  // Swing with A until the test says so. It is told how many laps the load has gone round the ship.
  function* swing(name, test, within = 10) {
    const bearing = () => Math.atan2(load(name).z - s.ship.z, load(name).x - s.ship.x);
    let last = bearing(), swept = 0;
    const before = swung.laps;
    keys.add('KeyA');
    yield* until(`the swing with the ${name}`, () => {
      if (s.rope == null) throw new Error(`the rope let go of the ${name} by itself`);
      const now = bearing(); swept += wrap(now - last); last = now;
      const laps = Math.abs(swept) / TAU;
      swung.laps = before + laps;
      return test(laps);
    }, within);
  }
  function* catchAndSwing(spec) {
    yield* putAhead(spec);
    yield* go();
    yield* catchAtClosest(spec.name);
    yield* swing(spec.name, (laps) => laps >= 1.5);
    keys.delete('KeyA');
    yield* letGo();
    yield* forSeconds(2);
    yield* stop();
  }
  // How far the load's course is off the rock.
  function offRock(name) {
    const body = load(name), rock = load('rock');
    return wrap(Math.atan2(rock.z - body.z, rock.x - body.x) - Math.atan2(body.vz, body.vx));
  }

  const fly = {
    * rest() { hold(); yield* forSeconds(2); },
    * cruise() {
      yield* go();
      yield* until('W to get the ship to cruise', () => speedOf(s.ship) > 150, 6);
      yield* forSeconds(4);
    },
    * slalom() {
      hold('KeyW', 'KeyD'); yield* turn('KeyD', 60); note('right');
      hold('KeyW', 'KeyA'); yield* turn('KeyA', 120); note('left');
      hold('KeyW', 'KeyD'); yield* turn('KeyD', 60); note('right again');
      hold('KeyW');
    },
    * boost() {
      hold('KeyW', 'ShiftLeft'); yield* forSeconds(1.5); note('boosted');
      hold('KeyW'); yield* forSeconds(2);
    },
    // A turns toward open space, away from the station.
    * corner() {
      hold('KeyW', 'ShiftLeft'); yield* forSeconds(0.4);
      hold('KeyW', 'ShiftLeft', 'KeyA'); yield* turn('KeyA', 90); note('round');
      yield* stop();
    },
    * crate() { yield* catchAndSwing(LOADS.crate); },
    * heavy() { yield* catchAndSwing(LOADS.heavy); },
    * throw() {
      const { name } = LOADS.wreck;
      yield* putAhead(LOADS.wreck);
      yield* go();
      yield* until('cruise', () => speedOf(s.ship) > 150, 5);
      hold('KeyW', 'ShiftLeft'); yield* forSeconds(0.6);
      hold('KeyW');
      yield* catchAtClosest(name);
      yield* swing(name, (laps) => laps >= 0.4);
      keys.add('ShiftLeft');
      yield* swing(name, (laps) => laps >= 0.4);
      keys.delete('ShiftLeft');
      // The pair drifts while it spins. The rock stands beside that course: close enough for the load to
      // reach, and clear of the ship, which carries on along it.
      const { ship } = s, wreck = load(name);
      const dx = ship.vx + wreck.vx, dz = ship.vz + wreck.vz, drift = Math.hypot(dx, dz) / 2;
      const way = (drift > 1 ? Math.atan2(dz, dx) : ship.rot) + ROCK_ASIDE;
      const away = ROCK.away + drift * 0.6;
      yield* put({ ...ROCK.body, x: ship.x + Math.cos(way) * away, z: ship.z + Math.sin(way) * away });
      let last = null, best = 0;
      const from = s.t;
      yield* swing(name, (laps) => {
        const off = offRock(name), pace = speedOf(load(name));
        const was = last ?? off, sweep = wrap(off - was) / frame;
        last = off; best = Math.max(best, pace);
        const then = off + sweep * (answer.lag + frame / 2);
        // It is about to point at the rock, or did between the last two pictures. A load near the back of its swing hardly moves, so wait for a
        // quick one, and settle for a slower one the longer that takes. A throw that never lines up is let
        // go anyway: a miss is worth filming, and the report says by how much.
        if (laps >= 3 || s.t - from > 6) return true;
        return pace > best * (0.75 - 0.25 * laps) && Math.abs(off) < 0.8 && (was > 0) !== (then > 0);
      });
      keys.delete('KeyA');
      yield* letGo();
      yield* forSeconds(2);
      yield* stop();
    },
    * tap() {
      yield* putAhead(LOADS.spare);
      yield* go();
      yield* catchAtClosest(LOADS.spare.name);
      yield* forSeconds(0.3);
      yield* letGo();
      yield* forSeconds(1.5);
      yield* stop('third person');
    },
    // In third person W dives instead of pushing. Banking starts the cruise, so A and D do all the work.
    * chase() {
      const { name } = LOADS.chase;
      hold('Backslash');
      yield* until('Backslash to change the view', () => s.view === 'racing', 3);
      hold('KeyD'); yield* turn('KeyD', 40); note('right');
      hold('KeyA'); yield* turn('KeyA', 80); note('left');
      hold('KeyD'); yield* turn('KeyD', 40); note('right again');
      hold();
      // Let the drift out of the last turn settle, or the load is placed on a course the ship then leaves.
      const from = s.t;
      yield* until('a straight course', () => s.t - from > 1.5
        || Math.abs(wrap(Math.atan2(s.ship.vz, s.ship.vx) - s.ship.rot)) * DEG < 3, 2);
      yield* putAhead(LOADS.chase);
      yield* catchAtClosest(name);
      yield* swing(name, (laps) => laps >= 1);
      keys.delete('KeyA');
      yield* letGo();
      yield* forSeconds(1);
    },
  };

  function* route() {
    for (const step of STEPS) {
      answer.step = step.id;
      note('start');
      try { yield* fly[step.id](); } catch (error) {
        const at = STEPS.indexOf(step) + 1;
        throw new Error(`Step ${at} (${step.title}): ${error.message}`);
      }
    }
  }
  let run = null;

  return {
    answer,
    tick(snapshot) {
      if (answer.done || answer.error) return answer;
      s = snapshot;
      if (lastRot != null) turned += wrap(s.ship.rot - lastRot);
      lastRot = s.ship.rot;
      if (lastT != null && s.t > lastT) frame += (Math.min(s.t - lastT, 0.1) - frame) * 0.2;
      lastT = s.t;
      try {
        if (s.trouble) throw new Error(`Step ${STEPS.findIndex((x) => x.id === answer.step) + 1}: ${s.trouble}`);
        run ||= route();
        if (run.next().done) answer.done = true;
      } catch (error) { answer.error = error; }
      if (answer.done || answer.error) { hold(); answer.aim = null; answer.place = null; }
      return answer;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The numbers. One line per step, read from what was flown.

/** trace rows: { t, wall, scale, step, ship: {...}, bodies: {...} }. Speeds in world units a second. */
export function measure(trace, notes) {
  const lines = [];
  for (const step of STEPS) {
    const rows = trace.filter((row) => row.step === step.id);
    if (rows.length < 2) continue;
    const speeds = rows.map((row) => speedOf(row.ship));
    let jolt = 0, turned = 0;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1].ship, b = rows[i].ship;
      jolt = Math.max(jolt, Math.hypot(b.vx - a.vx, b.vz - a.vz));
      turned += Math.abs(wrap(b.rot - a.rot)) * DEG;
    }
    const seconds = rows.at(-1).t - rows[0].t, wall = (rows.at(-1).wall - rows[0].wall) / 1000;
    const line = { step: step.id, title: step.title, seconds, topSpeed: Math.max(...speeds), endSpeed: speeds.at(-1),
      biggestChange: jolt, noseTurned: turned, pictures: rows.length / wall, gameSpeed: seconds / wall };
    for (const note of notes.filter((n) => n.step === step.id)) {
      if (note.what === 'catch') Object.assign(line, { caughtAt: note.speed, pastClosest: note.past,
        onePicture: note.speed * wall / rows.length * line.gameSpeed, rope: note.line, presses: note.presses });
      if (note.what === 'let go') Object.assign(line, { laps: note.laps, swingSeconds: note.seconds,
        shipBeforeLetGo: note.speedBefore, shipAfterLetGo: note.speed, loadAfterLetGo: note.load });
    }
    const near = rows.filter((row) => step.id === 'throw' && row.bodies.rock && row.bodies.wreck)
      .map(({ bodies: { rock, wreck } }) => Math.hypot(rock.x - wreck.x, rock.z - wreck.z) - ROCK.body.radius - LOADS.wreck.radius);
    if (near.length) line.rockMissedBy = Math.max(0, Math.min(...near));
    lines.push(line);
  }
  return lines;
}

const whole = (n) => Math.round(n), tenth = (n) => n.toFixed(1);
export function describe(line, index) {
  const out = [`${String(index + 1).padStart(2)}. ${line.title}: ${tenth(line.seconds)} s`,
    `top speed ${whole(line.topSpeed)}`, `ends at ${whole(line.endSpeed)}`,
    `biggest change between two pictures ${whole(line.biggestChange)}`, `nose turned ${whole(line.noseTurned)} degrees`];
  if (line.rope != null) {
    out.push(`F at speed ${whole(line.caughtAt)}, ${tenth(line.pastClosest)} units past the closest point in the first picture with the rope on`
      + ` (the ship covers ${tenth(line.onePicture)} between pictures), rope ${whole(line.rope)}${line.presses > 1 ? `, on press ${line.presses}` : ''}`);
  }
  if (line.laps != null) {
    out.push(`${tenth(line.laps)} laps in ${tenth(line.swingSeconds)} s`,
      `letting go took the ship from ${whole(line.shipBeforeLetGo)} to ${whole(line.shipAfterLetGo)}, load left at ${whole(line.loadAfterLetGo)}`);
  }
  if (line.rockMissedBy != null) out.push(line.rockMissedBy < 5 ? 'hit the rock' : `missed the rock by ${whole(line.rockMissedBy)}`);
  out.push(`drawn at ${whole(line.pictures)} pictures a second, game at ${whole(line.gameSpeed * 100)}% speed`);
  return out.join(', ');
}

/**
 * When each filmed picture belongs in the clip. The clip runs at the game's own pace, so a laptop that
 * could only manage 70% speed while filming does not make the ship look slow. Slow motion the game asked
 * for (scale below 1) stays slow.
 */
export function clipTimes(trace) {
  let at = 0;
  const marks = trace.map((row, i) => {
    if (i) {
      const before = trace[i - 1];
      at += row.scale > 0.02 ? (row.t - before.t) / Math.min(1, row.scale) : (row.wall - before.wall) / 1000;
    }
    return { wall: row.wall, at };
  });
  return (wall) => {
    let lo = 0, hi = marks.length - 1;
    if (wall <= marks[0].wall) return 0;
    if (wall >= marks[hi].wall) return marks[hi].at;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (marks[mid].wall <= wall) lo = mid; else hi = mid; }
    const a = marks[lo], b = marks[hi];
    return a.at + (b.at - a.at) * (wall - a.wall) / Math.max(1e-6, b.wall - a.wall);
  };
}

// ---------------------------------------------------------------------------------------------
// The recorder. Everything below needs the game, the lock or ffmpeg.

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = path.join(ROOT, '.devshots', 'feel-route');
const SELF = 'scripts/capture-feel-route.mjs';
const LIMIT_MIN = 10;
const TOO_LATE_MS = 750;
const SIZE = { width: 1280, height: 720 };
const PARK = { x: 760, y: 250 }; // where the pointer rests when nothing is being aimed at
// Same seed and same empty stretch every time: north of Helios, clear of its stations, fields and lanes.
const START = { seed: 47, name: 'Feel route', sandboxSetup: { sectorId: 'sector_helios_prime',
  spawnAtZoneId: 'zone_helios_core', spawnAtZoneOffset: { x: -3400, z: -4500 } } };
const began = Date.now();
const log = (text) => console.log(`[feel ${String(Math.round((Date.now() - began) / 1000)).padStart(3)} s] ${text}`);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const gitEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1' };
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true, env: gitEnv, maxBuffer: 1 << 26 }).trim();

function ffmpeg(args, seconds = 240) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true, stdio: ['ignore', 'inherit', 'pipe'] });
    let text = '';
    const timer = setTimeout(() => { child.kill(); text += `took longer than ${seconds} s`; }, seconds * 1000);
    child.stderr.on('data', (chunk) => { text = (text + chunk).slice(-2000); });
    child.on('error', (error) => { clearTimeout(timer); reject(new Error(`ffmpeg would not start: ${error.message}`)); });
    child.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${text.trim()}`)); });
  });
}
const ENCODE = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];

/** pictures: [{ file, at }] with at in clip seconds. */
export async function encodeClip(dir, pictures, target) {
  const kept = pictures.filter((picture, i) => i === pictures.length - 1 || pictures[i + 1].at - picture.at > 1e-4);
  const lines = ['ffconcat version 1.0'];
  kept.forEach((picture, i) => {
    lines.push(`file '${picture.file}'`, `duration ${(i + 1 < kept.length ? kept[i + 1].at - picture.at : 1 / 60).toFixed(5)}`);
  });
  lines.push(`file '${kept.at(-1).file}'`);
  const list = path.join(dir, 'frames.ffconcat');
  await writeFile(list, lines.join('\n') + '\n');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-vf',
    `scale=${SIZE.width}:${SIZE.height}:force_original_aspect_ratio=decrease,pad=${SIZE.width}:${SIZE.height}:-1:-1,setsar=1`,
    '-fps_mode', 'cfr', '-r', '60', ...ENCODE, target]);
}

/** Before on the left, after on the right. Every step starts together; the shorter side holds its last picture. */
export async function encodeSideBySide(left, right, target) {
  const steps = left.steps.map((a) => [a, right.steps.find((b) => b.step === a.step)]).filter(([, b]) => b);
  if (!steps.length) throw new Error('The two clips share no step.');
  const parts = [], names = [];
  steps.forEach((pair, i) => {
    const longest = Math.max(...pair.map((s) => s.to - s.from));
    pair.forEach((s, side) => parts.push(`[${side}:v]trim=${s.from.toFixed(3)}:${s.to.toFixed(3)},setpts=PTS-STARTPTS,`
      + `tpad=stop_mode=clone:stop_duration=${(longest - (s.to - s.from) + 0.1).toFixed(3)},trim=0:${longest.toFixed(3)},setpts=PTS-STARTPTS[s${side}n${i}]`));
    parts.push(`[s0n${i}][s1n${i}]hstack=inputs=2[p${i}]`);
    names.push(`[p${i}]`);
  });
  parts.push(`${names.join('')}concat=n=${names.length}:v=1[out]`);
  await ffmpeg(['-i', left.clip, '-i', right.clip, '-filter_complex', parts.join(';'), '-map', '[out]', '-r', '60', ...ENCODE, target]);
}

async function joinBeforeAndAfter() {
  const [left, right] = await Promise.all(['before', 'after'].map(async (label) => {
    const dir = path.join(OUT, label), file = path.join(dir, 'report.json');
    if (!existsSync(file)) throw new Error(`There is no ${label} clip yet. Expected ${file}`);
    const report = JSON.parse(await readFile(file, 'utf8'));
    return { clip: path.join(dir, `${label}.mp4`), steps: report.steps };
  }));
  const target = path.join(OUT, 'side-by-side.mp4');
  await encodeSideBySide(left, right, target);
  log(`Side by side, before on the left: ${target}`);
}

/** Pack that commit's own code. Its pictures and models come from this checkout, so say what differs. */
export async function packCommit(rev, dir) {
  const commit = git('rev-parse', '--verify', `${rev}^{commit}`);
  const changed = (...paths) => git('diff', '--name-only', '--no-renames', commit, '--', ...paths).split('\n').filter(Boolean);
  // The pack carries every script, stylesheet and data file. Other code in src or vendor would come from the checkout.
  const mixed = changed('src', 'vendor').filter((file) => !(file.startsWith('src/') && /\.(js|json|md)$/.test(file)));
  if (mixed.length) throw new Error(`These files differ from ${commit.slice(0, 11)} and cannot be served from it: ${mixed.join(', ')}`);
  const assets = changed('assets');
  const file = path.join(dir, `feel-${commit.slice(0, 11)}-${process.pid}.json.gz`);
  const made = spawnSync(process.execPath, ['scripts/create-source-baseline.mjs', '--all-runtime', `--commit=${commit}`,
    `--out=${path.relative(ROOT, file).replaceAll('\\', '/')}`],
  { cwd: ROOT, encoding: 'utf8', windowsHide: true, env: gitEnv, timeout: 180_000, maxBuffer: 1 << 26 });
  if (made.status !== 0) throw new Error(`Could not pack ${rev}: ${(made.stderr || made.error?.message || '').trim()}`);
  return { commit, file, assets, files: JSON.parse(made.stdout).fileCount };
}

// Runs in the page, once per picture. It reads the game and sends one snapshot out. It never writes to it.
async function watchFlight(margin) {
  const [lane, steering] = await Promise.all([import('/src/core/simLaneCommands.js'), import('/src/systems/racingSteer.js')]);
  const { state, helpers } = window.SF, bodies = {}, heard = new Set(), screen = {};
  addEventListener('keydown', (event) => heard.add(event.code), true);
  addEventListener('keyup', (event) => heard.delete(event.code), true);
  let blockedSince = null, refused = null;
  window.__feelPlace = ({ name, kind, mass, radius, x, z }) => {
    const rock = kind === 'rock', crate = kind === 'crate';
    const token = lane.laneSpawnEntity({
      type: rock ? 'asteroid' : crate ? 'payload' : 'wreck', pos: { x, z }, vel: { x: 0, z: 0 },
      radius, mass, hull: 1e5, hullMax: 1e5,
      physicsBody: { schemaVersion: 1, mass, radius, inertiaY: radius * radius * 0.5 * mass, material: 'payload', dynamic: !rock, ccd: !rock, revision: 0 },
      data: rock ? { typeId: 'ast_common_rock' } : crate ? { payloadType: 'freight', masslineTetherable: true }
        : { parentType: 'ship', loot: [], salvagePool: {}, salvageTimeLeft: 0, masslineTetherable: true },
    });
    if (token == null) refused = 'the rules worker is not taking new bodies';
    else lane.onLaneSpawnAck(token, (id, ok, error) => { if (ok && id != null) bodies[name] = id; else refused = `the game refused the ${name}: ${error || 'no reason given'}`; });
  };
  const onScreen = (x, z) => {
    const p = helpers.worldToScreen({ x, y: 0, z }, screen);
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y, seen: !p.behind
      && p.x > margin && p.y > margin && p.x < innerWidth - margin && p.y < innerHeight - margin } : { x: 0, y: 0, seen: false };
  };
  function look() {
    if (window.__feelStop) return;
    requestAnimationFrame(look);
    const ship = state.entities.get(state.playerId);
    const now = performance.timeOrigin + performance.now();
    const blocked = state.input?.blocked || document.body.classList.contains('ui-modal-open') || document.body.classList.contains('ui-live-screen');
    blockedSince = blocked ? blockedSince ?? now : null;
    const trouble = refused || (state.mode !== 'flight' ? `the game left flight (${state.mode})`
      : !ship?.alive ? 'the ship is gone' : blockedSince && now - blockedSince > 1000 ? 'a screen is covering the flight' : null);
    if (!ship) { window.__feelSnapshot(JSON.stringify({ trouble })); return; }
    const line = state.render?.combatLine?.managed === true ? state.render.combatLine.tether
      : state.player.tether?.active ? state.player.tether : null;
    const out = {};
    for (const [name, id] of Object.entries(bodies)) {
      const body = state.entities.get(id);
      if (!body?.pos) continue;
      const vx = body.vel?.x || 0, vz = body.vel?.z || 0, dx = vx - ship.vel.x, dz = vz - ship.vel.z;
      // The camera rides with the ship, so what moves across the picture is the difference.
      const here = onScreen(body.pos.x, body.pos.z), soon = onScreen(body.pos.x + dx * 0.1, body.pos.z + dz * 0.1);
      out[name] = { id, x: body.pos.x, z: body.pos.z, vx, vz, drawn: !!(body.mesh || body.view?.root),
        inView: here.seen && soon.seen, sx: here.x, sy: here.y, mx: (soon.x - here.x) * 10, my: (soon.y - here.y) * 10 };
    }
    window.__feelSnapshot(JSON.stringify({ t: state.simTime, wall: now, scale: state.timeScale ?? 1, trouble,
      ship: { x: ship.pos.x, z: ship.pos.z, vx: ship.vel.x, vz: ship.vel.z, rot: ship.rot, bank: ship.bank || 0 },
      rope: line?.targetId ?? null, view: steering.resolveSteeringView(state), heard: [...heard], bodies: out }));
  }
  requestAnimationFrame(look);
}

// Watch every picture, ask the pilot, press what it says. Resolves when the route is flown.
function flyRoute(page, pilot, { film, picture, dir }) {
  const trace = [], held = new Set(), stills = [];
  let hands = Promise.resolve(), pointing = 0, placed = null, noted = 0, step = null, settle, clock = null, moved = Date.now(), over = false, prompt = Infinity;
  const flown = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  flown.catch(() => {}); // it may fail before anybody is waiting on it
  const press = (code, down) => {
    down ? held.add(code) : held.delete(code);
    hands = hands.then(() => page.keyboard[down ? 'down' : 'up'](code)).catch((error) => settle.reject(error));
  };
  // Through the same line as the film: Playwright's own mouse is unreliable while pictures are streaming.
  const point = (x, y) => {
    if (Date.now() - pointing < 250) return;
    const mine = pointing = Date.now();
    film.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.min(SIZE.width - 2, Math.max(2, x)), y: Math.min(SIZE.height - 2, Math.max(2, y)) })
      .catch(() => {}).finally(() => { if (pointing === mine) pointing = 0; });
  };
  const still = (note) => {
    const shot = picture();
    if (!shot) return;
    const at = STEPS.findIndex((s) => s.id === note.step) + 1;
    const name = `${String(stills.length + 1).padStart(2, '0')}-step${at}-${note.step}-${note.what.replaceAll(' ', '-')}.jpg`;
    stills.push(writeFile(path.join(dir, 'stills', name), shot).catch(() => {}));
  };
  const onSnapshot = (text) => {
    if (over) return;
    const s = JSON.parse(text);
    if (s.t !== clock) { clock = s.t; moved = Date.now(); }
    if (!s.ship) { settle.reject(new Error(s.trouble || 'the ship is missing')); return; }
    // A pilot flying on old pictures presses F seconds late and blames the rope. Say what really happened.
    const age = Date.now() - s.wall, late = age - (prompt = Math.min(prompt, age));
    if (late > TOO_LATE_MS) {
      settle.reject(new Error(`The laptop froze the recorder: this picture is ${tenth(late / 1000)} s old. Nothing is wrong with the flight; film it again.`));
      return;
    }
    const answer = pilot.tick(s);
    trace.push({ t: s.t, wall: s.wall, late: Math.round(late), scale: s.scale, step: answer.step, ship: s.ship, rope: s.rope, bodies: s.bodies, keys: [...answer.keys] });
    if (answer.step !== step) {
      step = answer.step;
      const at = STEPS.findIndex((x) => x.id === step);
      if (at >= 0) log(`Step ${at + 1}/${STEPS.length}: ${STEPS[at].title}`);
    }
    for (; noted < answer.notes.length; noted++) {
      const note = answer.notes[noted];
      still(note);
      if (note.what === 'catch') log(`  caught the ${note.name}, ${tenth(note.past)} units past the closest point`);
      if (note.what === 'let go') log(`  let go after ${tenth(note.laps)} laps`);
    }
    if (answer.place && placed !== answer.place) {
      placed = answer.place;
      page.evaluate((spec) => window.__feelPlace(spec), placed).catch((error) => settle.reject(error));
    }
    const target = answer.aim && s.bodies[answer.aim];
    if (target) point(target.sx + target.mx * answer.lag, target.sy + target.my * answer.lag);
    else point(PARK.x, PARK.y);
    for (const code of [...held]) if (!answer.keys.has(code)) press(code, false);
    for (const code of answer.keys) if (!held.has(code)) press(code, true);
    if (answer.error) {
      const unheard = [...held].filter((code) => !s.heard.includes(code));
      settle.reject(new Error(answer.error.message + ` (ship speed ${whole(speedOf(s.ship))}, rope ${s.rope ?? 'free'}`
        + `${unheard.length ? `, the page never saw ${unheard.join(' and ')}` : ''})`));
    } else if (answer.done) settle.resolve();
  };
  const stalled = setInterval(() => {
    if (Date.now() - moved > 20_000) settle.reject(new Error(`The game clock stopped at ${clock == null ? 'the start' : `${tenth(clock)} s`} for 20 s.`));
  }, 1000);
  return { trace, onSnapshot, flown,
    async letGoOfEverything() {
      over = true;
      clearInterval(stalled);
      await Promise.race([hands, pause(2000)]);
      for (const code of held) await Promise.race([page.keyboard.up(code).catch(() => {}), pause(1000)]);
      held.clear();
      await Promise.all(stills);
    } };
}

async function openEmptySpace(page, baseUrl) {
  const { readVisualFlight } = await import('./lib/visualProbeFlight.mjs');
  const { installCspSafePlaywrightPolling, installFrameKeepalive } = await import('./lib/playwrightCspPolling.mjs');
  installCspSafePlaywrightPolling(page);
  await installFrameKeepalive(page);
  await page.addInitScript(() => sessionStorage.setItem('sf.cinematicSeen', '1'));
  log('Opening the title screen');
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForSelector('[data-screen="mainMenu"] [data-action="newGame"]', { state: 'visible', timeout: 120_000 });
  await page.waitForFunction(async () => window.SF?.state?.mode === 'menu'
    && !!(await import('/src/core/simLaneCommands.js')).laneCommandSink(), null, { timeout: 60_000 });
  const gpu = await page.evaluate(() => {
    const gl = window.SF.state.render?.renderer?.getContext?.();
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return String((gl && gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) || 'unknown');
  });
  log(`Drawing on ${gpu}`);
  if (/swiftshader|software|basic render/i.test(gpu)) throw new Error('The browser is drawing in software, so the clip would be useless.');
  log('Starting a new Adventure in empty space');
  await page.evaluate((start) => window.SF.bus.emit('game:new', start), START);
  const flight = await page.waitForFunction(readVisualFlight, null, { timeout: 180_000 });
  if (flight.failed) throw new Error(`The game did not start: ${flight.failed}`);
  const ship = await page.evaluate(() => {
    const { state } = window.SF;
    return { hull: state.player.ownedShips?.[state.player.activeShipIndex]?.defId, sector: state.world?.currentSectorId };
  });
  // The first lesson claims the first F for its own rock, so it has to be over.
  await page.waitForFunction(() => window.SF.state.onboarding?.finished === true && !window.SF.state.onboarding.active,
    null, { timeout: 30_000 }).catch(() => { throw new Error('The opening lesson never stood down, and it would take the first F.'); });
  if (ship.hull !== 'ship_kestrel') throw new Error(`Expected the Hitch (ship_kestrel), got ${ship.hull}.`);
  log(`In flight: ${ship.hull}, ${ship.sector}`);
  // Hull models and their shaders keep arriving for a while. Filming that would show loading, not feel.
  await page.waitForFunction(() => {
    const ship = window.SF.state.entities.get(window.SF.state.playerId);
    return String((ship?.mesh || ship?.view?.root)?.userData?.authoredAssetState || '').startsWith('authored');
  }, null, { timeout: 60_000 }).catch(() => log('The finished hull never reported in. Filming what is there.'));
  const { waitForRealtime } = await import('./lib/bench/frameStripCapture.mjs');
  const pace = await waitForRealtime(page, { maxWaitMs: 40_000, requiredWindows: 2, log: (text) => log(`  settling, ${text}`) });
  if (!pace.reachedFloor) log('The laptop is not keeping up. Filming anyway; the clip still plays at the game\'s own pace.');
  return { gpu, ...ship };
}

async function record({ rev, label }) {
  const work = path.join(OUT, `${label}-run`), done = path.join(OUT, label);
  const scratch = process.env.SPACEFACE_GAME_LOCK_SCRATCH || path.join(ROOT, '.devshots', 'source-baselines');
  await rm(work, { recursive: true, force: true });
  await mkdir(path.join(work, 'stills'), { recursive: true });
  await mkdir(path.join(work, 'frames'), { recursive: true });
  await mkdir(scratch, { recursive: true });
  let pack = null, server = null, browser = null, film = null, flight = null, failure = null, scene = null;
  const pilot = createPilot(), pictures = [], writes = [];
  let latest = null, tooLate;
  const limit = new Promise((_, reject) => {
    tooLate = setTimeout(() => reject(new Error(`Gave up after ${LIMIT_MIN} minutes.`)), LIMIT_MIN * 60_000);
  });
  limit.catch(() => {});
  // The last word, if even the clean-up hangs.
  const abandon = setTimeout(() => { log('The clean-up hung. Stopping.'); process.exit(1); }, (LIMIT_MIN + 5) * 60_000);
  abandon.unref();
  try {
    await Promise.race([limit, (async () => {
      log(`Packing ${rev}`);
      pack = await packCommit(rev, scratch);
      log(`Packed ${pack.files} files of ${pack.commit.slice(0, 11)}`);
      if (pack.assets.length) log(`Note: ${pack.assets.length} models or pictures come from this checkout and differ from that commit`);
      const { acquireVisualProbeServer } = await import('./lib/visualProbeServer.mjs');
      const { seedSettings } = await import('./lib/probeSaves.mjs');
      // A pilot who has seen the lessons, so no card or hint covers the clip. Everything else is as shipped.
      server = await acquireVisualProbeServer({ root: ROOT, sourceOverlay: pack.file, seedDrawer: (drawer) => seedSettings(drawer, {
        version: 1, updatedAt: new Date().toISOString(),
        settings: { completedFirstHour: true, accessibility: { firstLightOffered: true, firstLightChoice: 'kept' }, gameplay: { tutorialHints: false } },
      }) });
      const served = await (await fetch(`${server.baseUrl}/__source_overlay_identity`)).json();
      if (served.sourceCommit !== pack.commit) throw new Error(`The server offers ${served.sourceCommit}, not ${pack.commit}.`);
      const { loadPlaywright } = await import('./lib/load-playwright.mjs');
      const { chromium } = await loadPlaywright();
      const chrome = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find(existsSync);
      // headless: false is turned into a windowless launch on the real graphics chip by quietLaunch.mjs.
      browser = await chromium.launch({ headless: false, timeout: 60_000, args: [`--window-size=${SIZE.width},${SIZE.height + 40}`],
        ...(chrome ? { executablePath: chrome } : {}) });
      const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const crashed = new Promise((_, reject) => {
        page.on('crash', () => reject(new Error('The game page crashed.')));
        browser.on('disconnected', () => reject(new Error('The browser closed.')));
      });
      crashed.catch(() => {});
      page.on('pageerror', (error) => log(`  page error: ${String(error?.message || error).slice(0, 200)}`));
      await Promise.race([crashed, (async () => {
        scene = await openEmptySpace(page, server.baseUrl);
        // Frames the browser has already made, taken as they come. A screenshot stalls the game for two seconds
        // and Playwright's own video is 25 pictures a second at a low bit rate; this keeps every picture and its time.
        film = await context.newCDPSession(page);
        film.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
          film.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
          latest = Buffer.from(data, 'base64');
          const file = `frames/${String(pictures.length).padStart(6, '0')}.jpg`;
          const shot = { file, wall: (metadata?.timestamp || Date.now() / 1000) * 1000, lost: false };
          pictures.push(shot);
          writes.push(writeFile(path.join(work, file), latest).catch(() => { shot.lost = true; }));
        });
        await page.mouse.move(PARK.x, PARK.y);
        await film.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: SIZE.width, maxHeight: SIZE.height, everyNthFrame: 1 });
        const first = Date.now();
        while (!latest) {
          if (Date.now() - first > 15_000) throw new Error('No picture arrived from the browser in 15 s.');
          await pause(50);
        }
        flight = flyRoute(page, pilot, { film, picture: () => latest, dir: work });
        await page.exposeFunction('__feelSnapshot', flight.onSnapshot);
        log('Flying');
        await page.evaluate(watchFlight, 40);
        await flight.flown;
        log('Route flown');
      })()]);
    })()]);
  } catch (error) { failure = error; }
  clearTimeout(tooLate);
  if (failure) log(`FAILED: ${failure.message}`);
  // Clean up in the order that matters: the keys, the film, the browser, the server and its save drawer.
  const tidy = async (what, job, ms = 10_000) => {
    try { await Promise.race([job(), pause(ms).then(() => { throw new Error('took too long'); })]); }
    catch (error) { log(`  could not ${what}: ${error.message}`); }
  };
  if (flight) await tidy('release the keys', () => flight.letGoOfEverything());
  if (film) await tidy('stop filming', () => film.send('Page.stopScreencast'), 3000);
  if (browser) await tidy('close the browser', () => browser.close());
  if (server) await tidy('close the server', () => server.close());
  if (pack) await tidy('delete the packed commit', () => rm(pack.file, { force: true }));

  const trace = flight?.trace ?? [], { notes, lag } = pilot.answer;
  try {
    await Promise.all(writes);
    if (trace.length > 1 && pictures.length > 1) {
      const clock = clipTimes(trace), from = trace[0].wall, to = trace.at(-1).wall;
      const filmed = pictures.filter((p) => !p.lost && p.wall >= from && p.wall <= to).map((p) => ({ file: p.file, at: clock(p.wall) }));
      const steps = STEPS.map(({ id }) => {
        const rows = trace.filter((row) => row.step === id);
        return rows.length > 1 && { step: id, from: clock(rows[0].wall), to: clock(rows.at(-1).wall) };
      }).filter(Boolean);
      const numbers = measure(trace, notes), lines = numbers.map(describe);
      const heading = `${label}: ${pack.commit.slice(0, 11)}, ${scene.hull}, seed ${START.seed}, ${scene.gpu}`
        + `, ${tenth(clock(to))} s of flight, keys answered in ${whole(lag * 1000)} ms`;
      await writeFile(path.join(work, 'numbers.txt'), [heading, ...lines, ...(failure ? [`FAILED: ${failure.message}`] : [])].join('\n') + '\n');
      await writeFile(path.join(work, 'report.json'), JSON.stringify({ label, commit: pack.commit, assetsFromCheckout: pack.assets,
        scene, start: START, failure: failure?.message ?? null, steps, numbers, notes }, null, 2));
      await writeFile(path.join(work, 'trace.ndjson'), trace.map((row) => JSON.stringify(row)).join('\n') + '\n');
      console.log([heading, ...lines].join('\n'));
      log(`Making the clip from ${filmed.length} pictures`);
      await encodeClip(work, filmed, path.join(work, `${label}.mp4`));
      await rm(path.join(work, 'frames'), { recursive: true, force: true });
      await rm(path.join(work, 'frames.ffconcat'), { force: true });
    }
  } catch (error) { failure ||= error; log(`FAILED: ${error.message}`); }
  clearTimeout(abandon);
  if (failure) { log(`What was filmed is in ${work}`); return 1; }
  await rm(done, { recursive: true, force: true });
  await rename(work, done);
  log(`Clip, stills and numbers: ${done}`);
  if (label === 'after' && existsSync(path.join(OUT, 'before', 'report.json'))) await joinBeforeAndAfter();
  return 0;
}

async function main(args) {
  const value = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (args.length === 1 && args[0] === '--side-by-side') { await joinBeforeAndAfter(); return 0; }
  const rev = value('rev'), label = value('label');
  if (args.length !== 2 || !rev || !['before', 'after'].includes(label)) {
    console.error(`usage: node ${SELF} --rev=<commit> --label=before|after\n       node ${SELF} --side-by-side`);
    return 2;
  }
  const { inheritedOwnerHoldsLock } = await import('./lib/gameLockOwnership.mjs');
  if (!inheritedOwnerHoldsLock()) {
    log('Asking for the game lock');
    return spawnSync(process.execPath, ['scripts/fleet/game-lock.mjs', 'run', '--', 'node', SELF, ...args],
      { cwd: ROOT, stdio: 'inherit', windowsHide: true }).status ?? 1;
  }
  return record({ rev, label });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => { log(`FAILED: ${error.message}`); process.exit(1); });
}
