// The five powers, telekinesis, the Rope's catch and the swarm under the pointer, photographed in the Swarm launch the
// boot job already makes. The keys and the mouse are real ones sent to the page. power-stage.mjs lays the scene in the
// simulation worker and sets the pace. The pictures are the browser's own drawn frames, taken as they go by, because a
// software frame takes over a second here and a stop for a screenshot costs several.
// Two pixels in the top left corner number each frame. The browser hands a picture over a frame or two late, and on
// 1 January 2027 pictures named by the clock showed the moment before the press.
// A power that cannot be reached costs its own pictures and no others.
// The moments in FILMS keep every drawn frame from just before the press until it is over. film-join.mjs makes each into
// a strip of twelve and a clip. On a slow machine the frames lie further apart, the moment is still whole.
import { Worker } from 'node:worker_threads';
import { constants, inflateSync } from 'node:zlib';
import { FILMS, FILM_SHOTS, FRAMES, POWER_SHOTS } from './power-sets.mjs';

/** In the simulation worker. */
async function runPower([stage, args]) {
  const host = (await import(self.location.href)).currentWorkerHost?.();
  if (!host) throw new Error('no simulation host');
  return (await import(new URL('/scripts/ci/evidence/power-stage.mjs', self.location.origin).href))[stage](host, args);
}

/**
 * In the page, before it loads. A frame can be told a time other than the real one, from which the game reads how long it
 * took, and drawing can be held. Until a film asks for either, everything passes straight through.
 */
export const installFilmClock = () => {
  const ask = window.requestAnimationFrame.bind(window), drop = window.cancelAnimationFrame.bind(window), kept = new Map();
  let real, told, held = false;
  const run = (draw, at) => {
    if (at !== real) { real = at; told = window.__sfFilmClock?.(at) ?? at; }
    return draw(told);
  };
  window.requestAnimationFrame = draw => {
    const id = ask(at => { if (held) kept.set(id, draw); else run(draw, at); });
    return id;
  };
  window.cancelAnimationFrame = id => { kept.delete(id); drop(id); };
  window.__sfFilmHold = on => {
    held = on;
    if (on) return;
    for (const draw of kept.values()) ask(at => run(draw, at));
    kept.clear();
  };
};

/**
 * In the page, once: number each frame in the corner, and note when it was drawn, the step of game time it showed and
 * where the pointer was. Answers which way the glass's right edge lies in the world.
 */
export const openLog = frames => {
  const { state, ctx } = window.SF;
  if (!window.__sfFrames) {
    const film = window.__sfFrames = { n: 0, log: [], x: 0 }, drawn = new BroadcastChannel(frames);
    const mark = document.createElement('div');
    Object.assign(mark.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', zIndex: '2147483647', pointerEvents: 'none' });
    document.documentElement.append(mark);
    window.addEventListener('mousemove', e => { film.x = e.clientX; }, true);
    // While march() has the clock, a frame lasts as long as the steps it shows. The swarm and the camera move on the time
    // a frame took, and a software frame of a second would let them run a tenth of one ahead of a world that took 3 steps.
    let owed = 0, marching = false, told = 0;
    // And one at a time: nothing more is drawn until the recorder has the last frame and the simulation has taken its next
    // steps. Left to itself the browser handed over half of them, and none of the second after Shove.
    let wanted = 0, got = 0, late;
    const draw = () => { clearTimeout(late); window.__sfFilmHold?.(false); };
    const offer = () => {
      if (!wanted || got < wanted) return;
      wanted = 0;
      drawn.postMessage(film.n); // march() in power-stage.mjs answers with the next few steps
    };
    film.seen = n => { got = n; offer(); };
    drawn.onmessage = ({ data }) => {
      marching = !data.done;
      owed += data.steps || 0;
      setTimeout(draw, 10); // what the steps did comes on another channel
    };
    window.__sfFilmClock = at => {
      if (!marching) return told = Math.max(told, at);
      told += Math.max(1, owed * 1000 / 60);
      owed = 0;
      return told;
    };
    let open = null;
    const close = () => {
      if (!open) return;
      const shown = state.render?.frameRecord?.display?.presentedTimeS;
      open.step = Math.round((Number.isFinite(shown) ? shown : state.simTime) * 60);
      film.log.push(open);
      open = null;
      if (film.log.length > 200) film.log.splice(0, 100);
      if (!marching) return;
      wanted = film.n;
      window.__sfFilmHold?.(true);
      clearTimeout(late);
      late = setTimeout(() => { got = wanted; offer(); draw(); }, 2500); // never for good
      offer();
    };
    const note = () => {
      close();
      const n = ++film.n;
      mark.style.background = `rgb(${[n >> 8, n >> 4, n].map(v => (v & 15) * 16 + 8).join()})`;
      open = { n, at: performance.now(), x: film.x };
      setTimeout(close, 0); // the first task after the frame
      requestAnimationFrame(note);
    };
    requestAnimationFrame(note);
  }
  const { pos } = state.entities.get(state.playerId);
  const on = (x, z) => { const { x: sx, y: sy } = ctx.helpers.worldToScreen({ x: pos.x + x, y: 0, z: pos.z + z }, {}); return { x: sx, y: sy }; };
  const o = on(0, 0), a = on(20, 0), b = on(0, 20);
  const way = { x: b.y - o.y, z: o.y - a.y };
  const sign = way.x * (a.x - o.x) + way.z * (b.x - o.x) < 0 ? -1 : 1, long = Math.hypot(way.x, way.z) || 1;
  return { x: sign * way.x / long, z: sign * way.z / long };
};

/**
 * In the page: wait until a frame has shown this step, or so many more frames are drawn, then say what was drawn and
 * where these things are on the glass. A spot is the id of a body, or [right, down] from the pilot.
 */
const reach = async ([step, frames, ms, right, spots]) => {
  const { state, ctx } = window.SF, film = window.__sfFrames;
  const stop = performance.now() + ms, from = film.n;
  const there = () => step != null ? film.log.at(-1)?.step >= step : film.log.at(-1)?.n >= from + frames;
  while (!there() && performance.now() < stop) await new Promise(done => setTimeout(done, 25));
  const pilot = state.entities.get(state.playerId)?.pos;
  const at = (spots || []).map(spot => {
    const p = Array.isArray(spot)
      ? { x: pilot.x + right.x * spot[0] - right.z * spot[1], z: pilot.z + right.z * spot[0] + right.x * spot[1] }
      : state.entities.get(spot)?.pos;
    if (!p) return null;
    const on = ctx.helpers.worldToScreen({ x: p.x, y: 0, z: p.z }, {});
    return { x: Math.min(1200, Math.max(80, on.x)), y: Math.min(640, Math.max(90, on.y)) };
  });
  return { log: film.log.slice(-60), screen: document.body.dataset.kScreen || '', at };
};

/** In the page: how finely the world is drawn before it is put on the glass. The HUD stays at its own size. */
const drawAt = scale => { window.SF.state.render.dynResScale = scale; };

/** In the page: the player's own Motion effects setting, as the settings screen writes it, but not kept. */
const calmMotion = calm => {
  const { state, bus } = window.SF;
  for (const [section, key, value] of [['accessibility', 'motionPreference', calm ? 'reduce' : 'full'], ['video', 'motionReduce', calm]]) {
    state.settings[section][key] = value;
    bus.emit('settings:changed', { section, key, value, persist: false });
  }
};

/** The number in a picture's top left corner. The first pixel of a PNG has nothing before it to be stored against. */
export function frameNumber(png) {
  let at = 8;
  while (at + 8 < png.length && png.toString('latin1', at + 4, at + 8) !== 'IDAT') at += 12 + png.readUInt32BE(at);
  const size = png.readUInt32BE(at);
  const head = inflateSync(png.subarray(at + 8, at + 8 + Math.min(size, 4096)), { finishFlush: constants.Z_SYNC_FLUSH });
  return (head[1] >> 4) << 8 | (head[2] >> 4) << 4 | head[3] >> 4;
}

/** For each wish, the first drawn frame after the last one chosen that is at or past its step (or its number). */
export function chooseFrames(log, wishes) {
  let after = 0;
  return wishes.map(wish => {
    const row = log.find(row => row.n > after && (wish.n != null ? row.n >= wish.n : row.step >= wish.step)) ?? log.findLast(row => row.n > after);
    if (row) after = row.n;
    return row ?? null;
  });
}

/** How many steps to give each frame of the beats still to come, so that they fit the time that is left. */
export function spread(beats, at, frameMs, leftMs) {
  let frames = 0, from = at;
  for (const { to, per, then } of beats) { frames += Math.max(0, to - from) / per; from = then ? 0 : Math.max(from, to); }
  return Math.max(1, frames * frameMs / Math.max(1, leftMs));
}

/** The frames of a film: [{ n, step }] without those that show the same step under the same hand. */
export function filmRows(log, first, last) {
  return log.filter(row => row.n >= first && row.n <= last).filter((row, i, all) => !i || row.step !== all[i - 1].step || row.x !== all[i - 1].x);
}

/** Joined on another thread, so that the next moment can be filmed meanwhile. */
const join = (frames, options) => new Promise((done, fail) => {
  const worker = new Worker(new URL('./film-join.mjs', import.meta.url), { workerData: { joinFilm: true, frames, options } });
  worker.once('message', done);
  worker.once('error', fail);
  worker.once('exit', () => fail(Error('nothing was joined')));
});

/** The browser's own frames, as it draws them, by number. */
async function startRecorder(page) {
  const session = await page.context().newCDPSession(page);
  const frames = new Map();
  let last = 0, quiet = false;
  session.on('Page.screencastFrame', ({ data, sessionId }) => {
    const ack = () => { session.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); };
    const png = Buffer.from(data, 'base64');
    let n;
    try { n = frameNumber(png); } catch { return ack(); }
    n += Math.round((last - n) / 4096) * 4096;
    // The same picture again, while the page waits: no hurry for a third.
    if (n === last) setTimeout(ack, 100); else ack();
    if (n !== last && !quiet) session.send('Runtime.evaluate', { expression: `window.__sfFrames?.seen(${n})` }).catch(() => {});
    last = n;
    frames.set(last, png);
    if (frames.size > 100) frames.delete(frames.keys().next().value);
  });
  await session.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  return {
    get last() { return last; },
    /** With `quiet` the page waits, and draws only now and then. */
    rest(on) { quiet = on; },
    get(n) { return frames.get(n); },
    /** This frame, or the nearest one the browser did hand over. */
    at(n) {
      const near = [...frames.keys()].filter(k => Math.abs(k - n) <= 1).sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0];
      return near == null ? null : frames.get(near);
    },
    async stop() { await session.send('Page.stopScreencast').catch(() => {}); await session.detach().catch(() => {}); },
  };
}

/**
 * `within` and `onPage` are live-moments' own timed calls, `shot` keeps a picture with its facts, `cards` takes the
 * first perk if a hand of cards is open. Every name ends as a picture or as a missing one.
 */
export async function livePowers(page, services) {
  const taken = new Set();
  try { await takePowers(page, { ...services, taken }); }
  finally { for (const name of [...FILM_SHOTS, ...POWER_SHOTS]) if (!taken.has(name)) services.missing(name); }
}

// Of the powers' time. What is filmed later than this could not be joined.
const FILM_MS = 205_000;

async function takePowers(page, { within, onPage, shot, cards, taken, now = Date.now, log = console.log, joined = join }) {
  const started = now();
  const inWorker = (stage, args, ms = 9_000) => within(ms, () => {
    const worker = page.workers().find(w => w.url().includes('wholeSimBrowserWorker'));
    if (!worker) throw Error('no simulation worker');
    return worker.evaluate(runPower, [stage, args]);
  });
  const right = await onPage(openLog, FRAMES);
  const reel = await startRecorder(page);
  let rows = [], frameMs = 1_200, sharp = 1, marching = true, saving = Promise.resolve();
  const filmed = [];

  /** So many steps of the simulation to each frame the browser manages. */
  const pace = steps => marching ? inWorker('march', { per: Math.min(12, Math.max(2, Math.round(steps))) })
    : inWorker('pace', { scale: Math.min(1, Math.max(0.02, steps * 1000 / 60 / frameMs)) });
  /** Sent in order and not waited for: the browser answers each one only between two slow frames. */
  const send = act => { Promise.resolve(act()).catch(() => {}); };
  const point = at => { if (!at) throw Error('nothing to point at'); send(() => page.mouse.move(at.x, at.y)); };
  /** What the game announces after this counts. Cleared first: a page at rest passes a key on at once. */
  const press = async key => { await inWorker('forget'); send(() => page.keyboard.press(key)); };

  const see = async ({ step = null, frames = 1, spots = [], ms = 9_000 } = {}) => {
    const { log: fresh, screen, at } = await onPage(reach, [step, frames, ms, right, spots], ms + 3_000);
    rows = [...rows.filter(row => row.n < (fresh[0]?.n ?? Infinity)), ...fresh].slice(-200);
    const last = rows.slice(-5), span = last.length - 1;
    if (span > 0) frameMs = Math.min(5_000, Math.max(50, (last[span].at - last[0].at) / span));
    if (screen === 'pilotCards') await cards();
    return at;
  };
  const lastFrame = () => rows.at(-1)?.n ?? 0;
  /** Bodies laid and drawn. Answers the set and where each spot is on the glass. */
  const lay = async (name, pick, more = {}) => {
    const set = await inWorker('setPower', { name, right, ...more });
    await pace(4);
    return { set, at: await see({ step: set.step + 1, spots: pick(set) }) };
  };
  const happened = async event => {
    const ran = await inWorker('follow', { event });
    if (ran.missed) throw Error(`no ${ran.missed} (saw ${Object.keys(ran.seen).join(' ') || 'nothing'})`);
    return ran.from;
  };
  /** Keep the frames that fulfil these wishes, { name: { step } or { n } }, while the next scene is being laid. */
  const keep = async (wishes, from = null) => {
    const names = Object.keys(wishes), drawnAt = sharp, body = await inWorker('readPower');
    let chosen = chooseFrames(rows, Object.values(wishes));
    // A frame slower than the last ones can step over two moments at once.
    for (let more = 0; more < 2 && chosen.includes(null); more++) {
      await see();
      chosen = chooseFrames(rows, Object.values(wishes));
    }
    saving = saving.then(async () => {
      const stop = now() + 4_000;
      for (const [i, name] of names.entries()) {
        const row = chosen[i];
        if (!row) continue;
        while (reel.last < row.n && now() < stop) await page.waitForTimeout(40);
        const png = reel.at(row.n);
        if (!png) continue;
        taken.add(name);
        await shot(name, { ...(from != null && { step: row.step - from }), fastest: body.fastest, alive: `${body.alive}/${body.of}`,
          held: body.held, lock: body.lock, ...(drawnAt < 1 && { sharpness: drawnAt }) }, png);
      }
    }).catch(error => log(`  swarm: a picture was not kept: ${String(error?.message || error).slice(0, 120)}`));
  };
  const scene = async (name, take) => {
    const from = now();
    try { await take(); } catch (error) {
      log(`  swarm: ${name} stopped: ${String(error?.message || error).slice(0, 200)}`);
      for (const key of ['KeyW', 'KeyD']) send(() => page.keyboard.up(key));
      send(() => page.mouse.up({ button: 'right' }));
      send(() => page.mouse.up());
    }
    log(`  swarm: ${name} took ${Math.round((now() - from) / 100) / 10} s, a frame ${Math.round(frameMs)} ms`);
  };
  /**
   * Film one moment. `ready` puts the hand on its `spots` before the press, `act` is the press and answers the step it
   * took hold on, and each beat is drawn `per` steps to a frame until `to`, counted from the press or from the last `then`.
   */
  const film = (name, { set: laid, spots = () => [], ready, act, beats, stills = {} }) => scene(`the film of ${name}`, async () => {
    if (now() - started > FILM_MS) throw Error('no time left to join it');
    const end = now() + FILMS[name].seconds * 1000;
    const { set, at } = await lay(laid, spots, { move: true });
    await pace(3);
    await ready?.(at);
    await ready?.(await see({ frames: 2, spots: spots(set) }));
    const first = lastFrame() - 1;
    const from = await act(set) ?? rows.at(-1).step;
    let base = from;
    for (const [i, { to, per, then }] of beats.entries()) {
      const step = rows.at(-1).step - base;
      await pace(per * spread(beats.slice(i), step, frameMs, end - now()));
      await see({ step: base + to, ms: Math.max(4_000, end - now() + 4_000) });
      if (then) { await then(); base = rows.at(-1).step; }
    }
    const shown = filmRows(rows, first, lastFrame()), drawnAt = sharp, body = await inWorker('readPower');
    if (Object.keys(stills).length) await keep(Object.fromEntries(Object.entries(stills).map(([still, step]) => [still, step === 'rest' ? { n: first } : { step: from + step }])), from);
    saving = saving.then(async () => {
      const stop = now() + 4_000;
      while (reel.last < shown.at(-1)?.n && now() < stop) await page.waitForTimeout(40);
      const frames = shown.map(row => ({ png: reel.get(row.n), step: row.step - from })).filter(frame => frame.png);
      if (frames.length < 4) throw Error(`only ${frames.length} frames of ${name}`);
      filmed.push({ name, frames, facts: { frames: frames.length, ...(body.seen['rope:freed'] && { letGo: body.seen['rope:freed'] - from }), alive: `${body.alive}/${body.of}`,
        ...(body.lightShips && { lightShips: body.lightShips }), hull: body.hull, ...(drawnAt < 1 && { sharpness: drawnAt }) } });
    }).catch(error => log(`  swarm: the film of ${name} was not kept: ${String(error?.message || error).slice(0, 160)}`));
  });
  /** Afterwards, three at a time with the page at rest: joined while the next was filmed, it cost the recorder its frames. */
  const joinAll = async () => {
    await saving;
    reel.rest(true);
    await Promise.all([1, 2, 3].map(async () => {
      for (let one; (one = filmed.shift());) {
        const { name, frames, facts } = one;
        try {
          const pictures = await joined(frames);
          for (const [part, key] of [['strip', 'strip'], ['strip-grey', 'stripGrey'], ['clip', 'clip'], ['clip-grey', 'clipGrey']]) {
            taken.add(`film-${name}-${part}`);
            await shot(`film-${name}-${part}`, { ...facts, shows: pictures.steps.join(' ') }, Buffer.from(pictures[key]));
          }
        } catch (error) { log(`  swarm: the film of ${name} was not joined: ${String(error?.message || error).slice(0, 160)}`); }
      }
    }));
    reel.rest(false);
  };
  /** The swarm at rest away from everything, then flung across the glass to where the next target is. */
  const restAndSweep = async view => {
    point({ x: 400, y: 470 });
    await see({ frames: 3 });
    await keep({ [`pointer-idle-${view}`]: { n: lastFrame() } });
    point({ x: 905, y: 235 });
    await see({ frames: 3 });
    const moved = rows.find(row => row.n > lastFrame() - 4 && row.x === 905);
    await keep({ [`pointer-sweep-${view}`]: { n: moved?.n ?? lastFrame() - 1 } });
  };
  const lockOn = async (view, foe) => {
    point(foe);
    await press('Tab');
    await see({ frames: 3 });
    await keep({ [`pointer-lock-${view}`]: { n: lastFrame() } });
  };

  // The same job has drawn a frame in 1.2 s on one machine and in over 3 s on the next, where the last half of the
  // pictures never came. On a slow one everything is softer, and says so. The pointer keeps its size either way.
  await scene('the pace of this machine', async () => {
    await pace(4);
    const from = (await see({ frames: 1 }), rows.at(-1).step);
    await see({ frames: 5 });
    if (rows.at(-1).step < from + 8) { marching = false; log(`  swarm: the frames do not lead the clock (${rows.at(-1).step - from} steps in five)`); await pace(4); }
    if (frameMs > 1_000) { await onPage(drawAt, sharp = 0.7); await see({ frames: 2 }); }
  });

  // First, in the order they would be missed: the friend in motion.
  const pressed = (key, event) => async () => { await press(key); return happened(event); };
  const aimAt = ([at]) => point(at);
  const swing = {
    set: 'swing', spots: set => [set.crates[0]], ready: aimAt,
    act: async () => { await press('KeyF'); const from = await happened('rope:latched'); send(() => page.keyboard.down('KeyD')); return from; },
    // Out over the load, round it, let go, and until what ran after the load is home.
    beats: [{ to: 24, per: 3 }, { to: 64, per: 5, then: () => press('KeyF') }, { to: 24, per: 3 }, { to: 42, per: 5 }],
  };
  const fly = async (name, more) => {
    send(() => page.keyboard.down('KeyW'));
    await film(name, { ...swing, ...more });
    for (const key of ['KeyW', 'KeyD']) send(() => page.keyboard.up(key));
  };
  await fly('rope', { stills: { 'rope-1': 1, 'rope-2': 8, 'rope-3': 18, 'pointer-load-overhead': 32 } });
  await scene('down into third person', async () => { await press('Backslash'); await see({ frames: 3 }); });
  await fly('rope-chase', { stills: { 'pointer-load-chase': 14 } });
  await scene('the swarm in third person', async () => {
    const { set } = await lay('rope', () => []);
    await restAndSweep('chase');
    const [foe] = await see({ spots: [set.foes[0]] });
    await lockOn('chase', foe);
  });
  await scene('back overhead', async () => { await press('Backslash'); await see({ frames: 2 }); });
  // The hand rests on the thing it will hit, as in a fight, not on the ship.
  let shoved = -Infinity;
  const shove = async (name, more) => {
    // Ready again five seconds after the last one, which was another film.
    if (rows.at(-1).step < shoved + 302) await scene('the wait for Shove', async () => { await pace(12); await see({ step: shoved + 302, ms: 20_000 }); });
    await film(name, { ready: aimAt, act: async () => shoved = await pressed('Digit2', 'shove')(), ...more });
  };
  await shove('shove', { set: 'burst', spots: set => [set.foes[1]], stills: { 'shove-1': 2, 'shove-2': 9, 'shove-3': 20 },
    beats: [{ to: 24, per: 2 }, { to: 54, per: 5 }, { to: 290, per: 12 }, { to: 312, per: 6 }] });
  await shove('shove-empty', { set: 'empty', spots: () => [[120, -60]], beats: [{ to: 24, per: 3 }, { to: 60, per: 9 }] });
  let path = [];
  await film('sweep', { set: 'sweep', stills: { 'pointer-idle-overhead': 'rest', 'pointer-sweep-overhead': 9 },
    spots: () => [[-70, 65], [75, -45], [150, -95]], ready: async at => { path = at; point(at[0]); },
    act: async () => {
      const from = rows.at(-1).step, [a, b, c] = path;
      for (let step = 0; step < 36; step = rows.at(-1).step - from) {
        const t = Math.min(1, (step + 5) / 36) * 2, [p, q, k] = t < 1 ? [a, b, t] : [b, c, t - 1];
        point({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
        await see();
      }
      return from;
    }, beats: [{ to: 54, per: 4 }] });
  await film('round9', { set: 'round9', spots: set => [set.foes[0]], ready: aimAt,
    act: async () => { send(() => page.mouse.down()); }, beats: [{ to: 72, per: 3 }] });
  send(() => page.mouse.up());
  await onPage(calmMotion, true).catch(() => {});
  await shove('calm', { set: 'burst', spots: set => [set.foes[1]], beats: [{ to: 24, per: 3 }, { to: 60, per: 9 }] });
  await onPage(calmMotion, false).catch(() => {});
  await scene('joining the films', joinAll);

  const three = (name, steps, from) => keep(Object.fromEntries(steps.map((step, i) => [`${name}-${i + 1}`, { step: from + step }])), from);
  const cast = (name, { event = name, key, spot, steps, perFrame }) => scene(name, async () => {
    const { at } = await lay(name, set => [spot ?? set.foes[0]]);
    await pace(perFrame);
    point(at[0]);
    await press(key);
    const from = await happened(event);
    await see({ step: from + steps.at(-1) });
    await three(name, steps, from);
  });
  await cast('pull', { key: 'Digit1', spot: [150, -45], steps: [2, 16, 36], perFrame: 7 });
  await scene('pin', async () => {
    const { at } = await lay('pin', set => [set.foes[0]]);
    await lockOn('overhead', at[0]);
    await pace(7);
    await press('Digit3');
    const from = await happened('pin:cast');
    await see({ step: from + 38 });
    await three('pin', [2, 16, 36], from);
  });
  await scene('bomb', async () => {
    const { at } = await lay('bomb', set => [set.rocks[0]]);
    await pace(12); // it flies for three quarters of a second
    point(at[0]);
    await press('Digit4');
    const stuck = await happened('bomb:stuck');
    await see({ step: stuck + 1 });
    await pace(7);
    await press('Digit4');
    const from = await happened('bomb:blast');
    await see({ step: from + 16 });
    await keep({ 'bomb-1': { step: stuck }, 'bomb-2': { step: from + 2 }, 'bomb-3': { step: from + 14 } }, from);
  });
  await scene('telekinesis', async () => {
    const { at } = await lay('telekinesis', () => [[75, -95], [195, -15], [135, -55], [60, 45]]);
    point(at[0]);
    send(() => page.mouse.down({ button: 'right' }));
    point(at[1]);
    await see({ frames: 2 });
    send(() => page.mouse.up({ button: 'right' }));
    point(at[2]);
    send(() => page.mouse.down());
    point(at[3]);
    await see({ frames: 2 });
    const held = lastFrame();
    await pace(8);
    send(() => page.mouse.up());
    const from = await happened('telekinesis:thrown');
    await see({ step: from + 20 });
    await keep({ 'telekinesis-1': { n: held }, 'telekinesis-2': { step: from + 3 }, 'telekinesis-3': { step: from + 18 } }, from);
  });
  await scene('plow', async () => {
    const { at } = await lay('plow', () => [[200, 0]]);
    await pace(10);
    point(at[0]);
    send(() => page.keyboard.down('KeyW'));
    await press('Digit5');
    const opened = await happened('rig');
    await see({ step: opened + 2 });
    const scooped = await happened('rig:scooped');
    await see({ step: scooped + 14 });
    await press('Digit5');
    const from = await happened('rig');
    await see({ step: from + 8 });
    await keep({ 'plow-1': { step: opened + 2 }, 'plow-2': { step: scooped + 12 }, 'plow-3': { step: from + 5 } }, from);
  });
  send(() => page.keyboard.up('KeyW'));
  await inWorker('strikePowers').catch(() => {});
  await saving;
  if (sharp < 1) await onPage(drawAt, 1).catch(() => {});
  await reel.stop();
  log(`  swarm: the powers took ${Math.round((now() - started) / 1000)} s`);
}
