// The five powers, telekinesis, the Rope's catch and the swarm under the pointer, photographed in the Swarm launch the
// boot job already makes. The keys and the mouse are real ones sent to the page. power-stage.mjs lays the scene in the
// simulation worker and sets the pace. The pictures are the browser's own drawn frames, taken as they go by, because a
// software frame takes over a second here and a stop for a screenshot costs several.
// Two pixels in the top left corner number each frame. The browser hands a picture over a frame or two late, and on
// 1 January 2027 pictures named by the clock showed the moment before the press.
// A power that cannot be reached costs its own pictures and no others.
import { constants, inflateSync } from 'node:zlib';
import { POWER_SHOTS } from './power-sets.mjs';

/** In the simulation worker. */
async function runPower([stage, args]) {
  const host = (await import(self.location.href)).currentWorkerHost?.();
  if (!host) throw new Error('no simulation host');
  return (await import(new URL('/scripts/ci/evidence/power-stage.mjs', self.location.origin).href))[stage](host, args);
}

/**
 * In the page, once: number each frame in the corner, and note when it was drawn, the step of game time it showed and
 * where the pointer was. Answers which way the glass's right edge lies in the world.
 */
const openLog = () => {
  const { state, ctx } = window.SF;
  if (!window.__sfFrames) {
    const film = window.__sfFrames = { n: 0, log: [], x: 0 };
    const mark = document.createElement('div');
    Object.assign(mark.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', zIndex: '2147483647', pointerEvents: 'none' });
    document.documentElement.append(mark);
    window.addEventListener('mousemove', e => { film.x = e.clientX; }, true);
    let open = null;
    const close = () => {
      if (!open) return;
      const shown = state.render?.frameRecord?.display?.presentedTimeS;
      open.step = Math.round((Number.isFinite(shown) ? shown : state.simTime) * 60);
      film.log.push(open);
      open = null;
      if (film.log.length > 200) film.log.splice(0, 100);
    };
    const note = now => {
      close();
      const n = ++film.n;
      mark.style.background = `rgb(${[n >> 8, n >> 4, n].map(v => (v & 15) * 16 + 8).join()})`;
      open = { n, at: now, x: film.x };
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

/** The browser's own frames, as it draws them, by number. */
async function startRecorder(page) {
  const session = await page.context().newCDPSession(page);
  const frames = new Map();
  let last = 0;
  session.on('Page.screencastFrame', ({ data, sessionId }) => {
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    const png = Buffer.from(data, 'base64');
    let n;
    try { n = frameNumber(png); } catch { return; }
    last = n + Math.round((last - n) / 4096) * 4096;
    frames.set(last, png);
    if (frames.size > 60) frames.delete(frames.keys().next().value);
  });
  await session.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  return {
    get last() { return last; },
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
  finally { for (const name of POWER_SHOTS) if (!taken.has(name)) services.missing(name); }
}

async function takePowers(page, { within, onPage, shot, cards, taken, now = Date.now, log = console.log }) {
  const started = now();
  const inWorker = (stage, args, ms = 9_000) => within(ms, () => {
    const worker = page.workers().find(w => w.url().includes('wholeSimBrowserWorker'));
    if (!worker) throw Error('no simulation worker');
    return worker.evaluate(runPower, [stage, args]);
  });
  const right = await onPage(openLog);
  const film = await startRecorder(page);
  let rows = [], frameMs = 1_200, sharp = 1, saving = Promise.resolve();

  /** So many steps of the simulation to each frame the browser manages. */
  const pace = steps => inWorker('pace', { scale: Math.min(1, Math.max(0.02, steps * 1000 / 60 / frameMs)) });
  /** Sent in order and not waited for: the browser answers each one only between two slow frames. */
  const send = act => { Promise.resolve(act()).catch(() => {}); };
  const point = at => { if (!at) throw Error('nothing to point at'); send(() => page.mouse.move(at.x, at.y)); };
  const press = key => send(() => page.keyboard.press(key));

  const see = async ({ step = null, frames = 1, spots = [], ms = 9_000 } = {}) => {
    const { log: fresh, screen, at } = await onPage(reach, [step, frames, ms, right, spots], ms + 3_000);
    rows = [...rows.filter(row => row.n < (fresh[0]?.n ?? Infinity)), ...fresh].slice(-120);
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
  const happened = async (event, keep = false) => {
    const ran = await inWorker('follow', { event, keep });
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
        while (film.last < row.n && now() < stop) await page.waitForTimeout(40);
        const png = film.at(row.n);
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
      send(() => page.keyboard.up('KeyW'));
      send(() => page.mouse.up({ button: 'right' }));
      send(() => page.mouse.up());
    }
    log(`  swarm: ${name} took ${Math.round((now() - from) / 100) / 10} s, a frame ${Math.round(frameMs)} ms`);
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
    press('Tab');
    await see({ frames: 3 });
    await keep({ [`pointer-lock-${view}`]: { n: lastFrame() } });
  };

  await scene('rope and the swarm overhead', async () => {
    const { set } = await lay('rope', () => [], { move: true });
    await pace(4);
    await restAndSweep('overhead');
    // The same job has drawn a frame in 1.2 s on one machine and in over 3 s on the next, where the last half of the
    // pictures never came. On a slow one the rest are softer, and say so.
    if (frameMs > 1_300) await onPage(drawAt, sharp = 0.7);
    const [rock] = await see({ spots: [set.rocks[0]] });
    await pace(8);
    point(rock);
    press('KeyF');
    const from = await happened('rope:latched');
    await see({ step: from + 34 });
    await keep({ 'rope-1': { step: from + 1 }, 'rope-2': { step: from + 8 }, 'rope-3': { step: from + 18 }, 'pointer-load-overhead': { step: from + 32 } }, from);
    press('KeyF');
  });
  const three = (name, steps, from) => keep(Object.fromEntries(steps.map((step, i) => [`${name}-${i + 1}`, { step: from + step }])), from);
  const cast = (name, { event = name, key, spot, steps, perFrame }) => scene(name, async () => {
    const { at } = await lay(name, set => [spot ?? set.foes[0]]);
    await pace(perFrame);
    point(at[0]);
    press(key);
    const from = await happened(event);
    await see({ step: from + steps.at(-1) });
    await three(name, steps, from);
  });
  await cast('pull', { key: 'Digit1', spot: [150, -45], steps: [2, 16, 36], perFrame: 13 });
  await cast('shove', { key: 'Digit2', steps: [2, 9, 20], perFrame: 8 });
  await scene('pin', async () => {
    const { at } = await lay('pin', set => [set.foes[0]]);
    await lockOn('overhead', at[0]);
    await pace(12);
    press('Digit3');
    const from = await happened('pin:cast');
    await see({ step: from + 38 });
    await three('pin', [2, 16, 36], from);
  });
  await scene('bomb', async () => {
    const { at } = await lay('bomb', set => [set.rocks[0]]);
    await pace(15); // it flies for three quarters of a second
    point(at[0]);
    press('Digit4');
    const stuck = await happened('bomb:stuck');
    await see({ step: stuck + 1 });
    await pace(7);
    press('Digit4');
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
    press('Digit5');
    const opened = await happened('rig');
    await see({ step: opened + 2 });
    const scooped = await happened('rig:scooped', true);
    await see({ step: scooped + 14 });
    press('Digit5');
    const from = await happened('rig');
    await see({ step: from + 8 });
    await keep({ 'plow-1': { step: opened + 2 }, 'plow-2': { step: scooped + 12 }, 'plow-3': { step: from + 5 } }, from);
  });
  send(() => page.keyboard.up('KeyW'));
  await scene('the swarm in third person', async () => {
    press('Backslash');
    const { set } = await lay('rope', () => []);
    await pace(6);
    await see({ frames: 3 }); // the glide down behind the ship
    await restAndSweep('chase');
    const [foe] = await see({ spots: [set.foes[0]] });
    await lockOn('chase', foe);
    const [rock] = await see({ spots: [set.rocks[0]] });
    point(rock);
    press('KeyF');
    const from = await happened('rope:latched');
    await see({ step: from + 16 });
    await keep({ 'pointer-load-chase': { step: from + 14 } }, from);
  });
  press('Backslash');
  await inWorker('strikePowers').catch(() => {});
  await saving;
  if (sharp < 1) await onPage(drawAt, 1).catch(() => {});
  await film.stop();
  log(`  swarm: the powers took ${Math.round((now() - started) / 1000)} s`);
}
