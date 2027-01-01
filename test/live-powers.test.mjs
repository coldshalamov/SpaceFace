// The boot job's pictures of the powers, without a browser: the same scenes on a real Swarm host, each power really
// happening to the bodies laid for it, and the picking of drawn frames by step.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lookup } from '../scripts/ci/evidence/catalog.mjs';
import { PNG } from 'pngjs';
import { animate, joinFrames, pickFrames } from '../scripts/ci/evidence/film-join.mjs';
import { chooseFrames, filmRows, frameNumber, installFilmClock, openLog, spread } from '../scripts/ci/evidence/live-powers.mjs';
import { FILMS, FILM_SHOTS, FRAMES, POWER_SETS, POWER_SHOTS } from '../scripts/ci/evidence/power-sets.mjs';
import { follow, forget, march, readPower, setPower, strikePowers } from '../scripts/ci/evidence/power-stage.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { createSimEventRingBuffer } from '../src/core/simEventRing.js';
import { foundryHallContains } from '../src/data/foundryHall.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { swarmLaunchConfig } from '../src/testing/bots/harness.js';

test('a picture is known by the number in its corner, and each moment gets its own', () => {
  for (const n of [0, 1, 0x3a7, 4095]) for (const filterType of [0, 1, 2, 3, 4]) {
    const data = Buffer.alloc(64 * 4 * 8, 200);
    for (const at of [0, 4, 256, 260]) data.set([n >> 8, n >> 4, n].map(v => (v & 15) * 16 + 8), at);
    assert.equal(frameNumber(PNG.sync.write({ width: 64, height: 8, data }, { filterType })), n);
  }
  const log = [[1, 100], [2, 104], [3, 112], [4, 120], [5, 131]].map(([n, step]) => ({ n, step }));
  const chosen = (...wishes) => chooseFrames(log, wishes).map(row => row?.n ?? null);
  assert.deepEqual(chosen({ step: 101 }, { step: 110 }, { step: 130 }), [2, 3, 5]);
  assert.deepEqual(chosen({ step: 101 }, { step: 102 }, { step: 103 }), [2, 3, 4], 'never the same frame twice');
  assert.deepEqual(chosen({ n: 2 }, { step: 200 }), [2, 5], 'a late picture is better than none');
  assert.deepEqual(chooseFrames([], [{ step: 1 }]), [null]);
});

test('every picture can be asked for by name', () => {
  assert.equal(lookup('powers').shots.length, POWER_SHOTS.length);
  assert.equal(lookup('swarm-pull-2').picture, 'swarm-pull-2');
  assert.deepEqual(lookup('powers-motion').shots, FILM_SHOTS.map(shot => 'swarm-' + shot));
  assert.equal(lookup('swarm-film-rope-clip-grey').picture, 'swarm-film-rope-clip-grey');
  for (const [name, { set }] of Object.entries(FILMS)) assert.ok(POWER_SETS[set], name);
});

test('a slow machine spreads a film out instead of cutting it short, and a still hand adds no frame', () => {
  const beats = [{ to: 24, per: 3 }, { to: 64, per: 5, then() {} }, { to: 24, per: 3 }];
  assert.equal(spread(beats, 0, 500, 30_000), 1, '24 frames in time');
  assert.equal(spread(beats, 0, 2_500, 30_000), 2);
  assert.equal(spread(beats.slice(2), 12, 1_000, 2_000), 2);
  const log = [[1, 0, 5], [2, 3, 5], [3, 3, 5], [4, 3, 9], [5, 6, 9], [6, 9, 9]].map(([n, step, x]) => ({ n, step, x }));
  assert.deepEqual(filmRows(log, 2, 5).map(row => row.n), [2, 4, 5]);
});

/** A page with nothing in it but frames: `frame(at)` is one turn of the browser. */
function emptyPage(t) {
  const asked = new Map(), kept = {};
  let id = 0;
  const page = { asked, requestAnimationFrame: draw => { asked.set(++id, draw); return id; }, cancelAnimationFrame: gone => asked.delete(gone), addEventListener() {} };
  for (const [name, value] of Object.entries({ window: page, document: { createElement: () => ({ style: {} }), documentElement: { append() {} } } })) {
    kept[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  const raf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  installFilmClock();
  Object.defineProperty(globalThis, 'requestAnimationFrame', { value: page.requestAnimationFrame, configurable: true, writable: true });
  kept.requestAnimationFrame = raf;
  t.after(() => { for (const [name, was] of Object.entries(kept)) if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name]; });
  page.frame = at => { const now = [...asked.values()]; asked.clear(); for (const draw of now) draw(at); };
  return page;
}

test('a frame is told the real time until a film gives it another, and a held one is drawn later, once', t => {
  const page = emptyPage(t), told = [], ask = () => window.requestAnimationFrame(now => told.push(now));
  const frame = at => { ask(); ask(); page.frame(at); };
  frame(100);
  let film = 100;
  window.__sfFilmClock = () => film += 50;
  frame(1_300);
  frame(2_500);
  window.__sfFilmClock = null;
  frame(3_700);
  assert.deepEqual(told.splice(0), [100, 100, 150, 150, 200, 200, 3_700, 3_700]);
  window.__sfFilmHold(true);
  ask();
  const gone = ask();
  page.frame(4_000);
  assert.deepEqual(told, []);
  window.cancelAnimationFrame(gone);
  window.__sfFilmHold(false);
  page.frame(4_100);
  page.frame(4_200);
  assert.deepEqual(told, [4_100]);
});

test('a film draws one frame at a time: seen by the recorder, then the next steps, then the next frame', async t => {
  const page = emptyPage(t), own = globalThis.BroadcastChannel, posts = [], game = { simTime: 1, playerId: 1, entities: new Map([[1, { pos: { x: 0, z: 0 } }]]) };
  let channel, times = [];
  globalThis.BroadcastChannel = class { constructor() { channel = this; } postMessage(n) { posts.push(n); } };
  t.after(() => { globalThis.BroadcastChannel = own; });
  window.SF = { state: game, ctx: { helpers: { worldToScreen: ({ x, z }) => ({ x, y: z }) } } };
  openLog(FRAMES);
  const film = window.__sfFrames, turn = () => new Promise(done => setTimeout(done, 25));
  const look = now => { times.push(now); window.requestAnimationFrame(look); };
  window.requestAnimationFrame(look);
  const drawAgain = async at => { page.frame(at); await turn(); };
  await drawAgain(1_000);
  await drawAgain(2_000);
  assert.deepEqual([film.n, posts.length], [2, 0], 'left alone until a march begins');
  const steps = async count => { game.simTime += count / 60; channel.onmessage({ data: { steps: count } }); await turn(); };
  await steps(3);
  await drawAgain(3_000);
  for (const at of [3_100, 3_200, 3_300]) await drawAgain(at);
  assert.deepEqual([film.n, posts], [3, []], 'nothing more is drawn, and nothing moves, before the recorder has it');
  film.seen(2);
  assert.deepEqual(posts, []);
  film.seen(3);
  assert.deepEqual(posts, [3]);
  await drawAgain(3_400);
  assert.equal(film.n, 3, 'nor before the next steps are done');
  await steps(6);
  await drawAgain(5_000);
  assert.deepEqual([film.n, film.log.at(-1).step], [4, 69]);
  assert.deepEqual(times.map(at => Math.round(at)), [1_000, 2_000, 2_050, 2_150], 'and each frame lasts as long as its steps');
  // A frame that the recorder never gets costs two and a half seconds.
  await new Promise(done => setTimeout(done, 2_600));
  assert.deepEqual(posts, [3, 4]);
  channel.onmessage({ data: { done: true } });
  await turn();
  await drawAgain(9_000);
  await drawAgain(9_100);
  assert.deepEqual([film.n, times.at(-1)], [6, 9_100], 'and after the march the page is its own again');
});

test('frames join into twelve numbered pictures and a clip that runs at the speed of the game', () => {
  // A white square that moves over a floor that does not.
  const frames = Array.from({ length: 20 }, (_, i) => {
    const data = Buffer.alloc(64 * 36 * 4, 255);
    for (let o = 0; o < data.length; o += 4) data.set((o / 4) % 64 >> 3 === i % 8 ? [255, 255, 255] : [40, 90, 130], o);
    return { png: PNG.sync.write({ width: 64, height: 36, data }), step: i * 3 - 3 };
  });
  const film = joinFrames(frames, { crop: [64, 36] });
  assert.deepEqual(film.steps, pickFrames(20).map(i => i * 3 - 3));
  assert.equal(film.steps.length, 12);
  const strip = PNG.sync.read(film.strip);
  assert.deepEqual([strip.width, strip.height], [1920, 1440]);
  for (const key of ['stripGrey', 'clipGrey']) {
    const { data } = PNG.sync.read(film[key]);
    assert.ok(data.every((v, i) => i % 4 > 2 || v === data[i - i % 4]), key + ' has no colour');
  }
  // What a browser reads from the clip: twenty frames, each up for the three steps until the next.
  const chunks = {}, delays = [], orders = [];
  for (let at = 8; at < film.clip.length;) {
    const size = film.clip.readUInt32BE(at), type = film.clip.toString('latin1', at + 4, at + 8);
    chunks[type] = (chunks[type] || 0) + 1;
    if (type === 'fcTL') delays.push(film.clip.readUInt16BE(at + 28));
    if (type === 'fcTL' || type === 'fdAT') orders.push(film.clip.readUInt32BE(at + 8));
    at += size + 12;
  }
  assert.deepEqual(chunks, { IHDR: 1, acTL: 1, fcTL: 20, IDAT: 1, fdAT: 19, IEND: 1 });
  assert.deepEqual(orders, orders.map((_, i) => i), 'one count over both kinds of chunk');
  assert.deepEqual(delays, [...Array(19).fill(50), 600]);
  assert.equal(film.clip.equals(film.clipGrey), false);
  assert.throws(() => animate([], []));
});

test('the real worker clock gives each drawn frame its steps and then stands still', async t => {
  const posts = [], before = globalThis.self;
  globalThis.self = { performance, postMessage: message => posts.push(message) };
  const settled = async (done, ms = 30_000) => {
    for (const stop = performance.now() + ms; !done();) {
      const failed = posts.find(post => post.kind === 'error');
      assert.ok(!failed && performance.now() < stop, failed?.message || 'the worker did not answer');
      await new Promise(next => setTimeout(next, 5));
    }
  };
  const worker = await import('../src/core/wholeSimBrowserWorker.js?live-powers');
  const send = data => self.onmessage({ data });
  // Node's own channel cannot read its message back here, so a plain one between the two ends.
  const own = globalThis.BroadcastChannel, ends = new Set();
  globalThis.BroadcastChannel = class {
    constructor(name) { this.name = name; ends.add(this); }
    postMessage(data) { for (const end of ends) if (end !== this && end.name === this.name) setTimeout(() => end.onmessage?.({ data })); }
    close() { ends.delete(this); }
  };
  const frames = new BroadcastChannel(FRAMES), told = [];
  frames.onmessage = ({ data }) => told.push(data.done ? 'done' : data.steps);
  t.after(async () => {
    globalThis.BroadcastChannel = own;
    send({ kind: 'shutdown', seq: 'bye' });
    await settled(() => posts.some(post => post.seq === 'bye'));
    if (before === undefined) delete globalThis.self; else globalThis.self = before;
  });
  send({ kind: 'init', seq: 'hello', profile: 'production', clockMode: 'worker-local', timeScale: 1, seed: 4242, settings: {}, eventRing: createSimEventRingBuffer(),
    timeEffectsSnapshot: { generation: 0, revision: 0, requests: {} } });
  await settled(() => posts.some(post => post.kind === 'ready'));
  let sequence = 0;
  const command = (commands, more) => send({ kind: 'clockCommand', commandSequence: ++sequence, lifecycleGeneration: 0, timeScale: 1, commands, steps: 0, ...more });
  command([{ t: 'rpc', seq: 1, p: { id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }]);
  command([{ t: 'mode', seq: 2, p: { mode: 'flight' } }]);
  send({ kind: 'clockControl', generation: 1, lifecycleGeneration: 0, active: true, timeScale: 1 });
  const host = worker.currentWorkerHost(), steps = () => Math.round(host.state.simTime * 60);
  await settled(() => host.state.mode === 'flight' && steps() > 3);
  const first = steps();
  march(host, { per: 3 });
  const seen = [];
  const draw = async ms => { frames.postMessage(0); await new Promise(next => setTimeout(next, ms)); seen.push(steps()); };
  await new Promise(next => setTimeout(next, 400));
  seen.push(steps());
  for (let i = 0; i < 4; i++) await draw(350);
  march(host, { per: 12 });
  await draw(700);
  const gaps = seen.slice(1).map((step, i) => step - seen[i]);
  t.diagnostic('steps a frame ' + gaps.join(' '));
  assert.ok(gaps.slice(0, 4).every(gap => gap >= 3 && gap <= 6), gaps.join());
  assert.ok(gaps[4] >= 12 && gaps[4] < 15, gaps.join());
  assert.ok(Math.abs(told.reduce((sum, steps) => sum + steps, 0) - (seen.at(-1) - first)) <= 1, 'the page is told every step it is given: ' + told.join());
  strikePowers(host);
  const held = steps();
  await settled(() => steps() > held + 20, 4_000);
});

test('each power reaches the bodies laid for it', async t => {
  const launch = swarmLaunchConfig({ seed: 73311, hullId: 'ship_hornet', loadout: null, wave: 1 });
  const h = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts: { seed: 73311, crucibleLaunch: true, crucibleSetup: launch } } });
  try {
    await h.enterFlight({ steps: 250 });
    const { state, host, input } = h, options = { wait: () => h.step(1) };
    const aim = at => {
      const point = { ...at, active: true, screenX: 700, screenY: 300 };
      input.ingestLaneDomEvent({ type: 'cursorProjection', ...point, tetherPointer: point });
      return point;
    };
    const tap = async (code, at) => {
      const point = at && aim(at);
      input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => point ?? null));
      await h.step(1);
      input.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
    };
    const play = async (event, steps, act, keep = false) => {
      if (!keep) forget(host);
      const pressed = Math.round(state.simTime * 60);
      await act?.();
      const ran = await follow(host, { event, ms: 20_000 }, options);
      assert.equal(ran.missed, undefined, JSON.stringify(ran));
      await h.step(steps);
      t.diagnostic(`${event} ${ran.from - pressed} steps after the press`);
      return readPower(host);
    };
    // The glass lies upside down over this floor: its right edge is towards -x.
    const right = { x: -1, z: 0 };
    const on = ([r, d]) => ({ x: pilot().pos.x - r, z: pilot().pos.z - d });
    const pilot = () => state.entities.get(state.playerId);
    const lay = async (name, more) => {
      const set = setPower(host, { name, right, ...more });
      await h.step(3);
      assert.ok(Math.abs(Math.sin(pilot().rot / 2)) > 0.99, name + ': the nose points right on the glass');
      return { ...set, foes: set.foes.map(id => ({ ...state.entities.get(id).pos })), rocks: set.rocks.map(id => ({ ...state.entities.get(id).pos })) };
    };

    const first = await lay('rope', { move: true });
    t.diagnostic('open ground ' + first.room);
    assert.ok(first.room > 250, 'room to throw things about');
    let read = await play('rope:latched', 20, () => tap('KeyF', first.rocks[0]));
    assert.equal(read.held, true);
    await tap('KeyF');
    await h.step(5);
    assert.equal(readPower(host).held, false);

    for (const [name, code, event, steps] of [['pull', 'Digit1', 'pull', 36], ['shove', 'Digit2', 'shove', 20]]) {
      const set = await lay(name);
      read = await play(event, steps, () => tap(code, name === 'pull' ? on([150, -45]) : set.foes[0]));
      t.diagnostic(`${name} ${JSON.stringify(read)}`);
      assert.ok(read.fastest > 30, name);
    }
    let set = await lay('pin');
    await tap('Tab', set.foes[0]);
    await h.step(4);
    assert.equal(readPower(host).lock, true, 'Tab takes the raider under the swarm');
    read = await play('pin:held', 22, () => tap('Digit3', set.foes[0]));
    t.diagnostic('pin ' + JSON.stringify(read));

    set = await lay('bomb');
    await play('bomb:stuck', 2, () => tap('Digit4', set.rocks[0]));
    read = await play('bomb:blast', 16, () => tap('Digit4', set.rocks[0]));
    t.diagnostic('bomb ' + JSON.stringify(read));
    assert.ok(read.fastest > 20);

    set = await lay('telekinesis');
    const mouse = async (type, button, ...spot) => {
      const cursorWorld = aim(on(spot));
      input.ingestLaneDomEvent({ type, button, clientX: 700, clientY: 300, overFlightCanvas: true, cursorWorld });
      await h.step(1);
    };
    await mouse('mousedown', 2, 75, -95);
    await mouse('mouseup', 2, 195, -15);
    assert.equal(state.player.telekinesis.boxes.length, 1);
    await mouse('mousedown', 0, 135, -55);
    read = await play('telekinesis:thrown', 20, () => mouse('mouseup', 0, 60, 45));
    t.diagnostic('telekinesis ' + JSON.stringify(read));
    assert.ok(read.fastest > 60);

    set = await lay('plow');
    input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    await play('rig', 3, () => tap('Digit5', on([200, 0])));
    read = await play('rig:scooped', 14, null, true);
    t.diagnostic('scooped ' + JSON.stringify(read));
    read = await play('rig', 8, () => tap('Digit5', on([200, 0])));
    t.diagnostic('launched ' + JSON.stringify(read));
    assert.ok(read.fastest > 150);

    // The films: the same swing as live-powers.mjs flies, then round 9's own light ships with the guns on.
    for (const code of ['KeyW', 'KeyD']) input.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
    set = setPower(host, { name: 'swing', right, move: true });
    input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    await h.step(18);
    const crate = state.entities.get(set.crates[0]), heading = pilot().rot;
    read = await play('rope:latched', 1, () => tap('KeyF', { ...crate.pos }));
    input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyD' }, () => null));
    await h.step(64);
    const turned = Math.abs(Math.atan2(Math.sin(pilot().rot - heading), Math.cos(pilot().rot - heading)));
    assert.equal(readPower(host).held, true, 'the Rope holds through the swing');
    read = await play('rope:freed', 1, () => tap('KeyF', { ...crate.pos }));
    t.diagnostic(`swing ${turned.toFixed(1)} rad ${JSON.stringify(read)}`);
    assert.ok(turned > 1.5 && read.fastest > 100, 'the ship comes round and the crate flies');
    for (const code of ['KeyW', 'KeyD']) input.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
    set = setPower(host, { name: 'round9', right, move: true });
    await h.step(90);
    read = readPower(host);
    const hall = activeFoundryHall(state), lights = host.runtime.getHelpers().broodRows.live().map(e => Math.hypot(e.pos.x - pilot().pos.x, e.pos.z - pilot().pos.z));
    assert.ok(foundryHallContains(hall, pilot().pos.x, pilot().pos.z, 0, 200), 'the fourth scene still stands in the hall');
    assert.ok(lights.filter(d => d < 300).length >= 25, 'the light ships are round the pilot');
    t.diagnostic(`round 9 ${set.crowd} ${JSON.stringify(read)}`);
    assert.ok(read.lightShips + read.alive >= 38, 'forty ships, give or take');
    assert.ok(read.hull > 30, 'and a pilot who lives to be photographed');
    assert.equal(setPower(host, { name: 'empty', right, move: true }).foes.length, 0);
    await h.step(300);
    await play('shove', 2, () => tap('Digit2', { x: pilot().pos.x + 120, z: pilot().pos.z }));
    assert.equal(readPower(host).lightShips, undefined, 'nobody near');
    assert.notEqual(state.run.phase, 'ended');
    assert.equal(strikePowers(host), true);
  } finally { await h.dispose(); }
});
