// The five powers, telekinesis, the Rope's catch and the swarm under the pointer, photographed in the Swarm launch the
// boot job already makes. The keys and the mouse are real ones sent to the page. power-stage.mjs lays the scene in the
// simulation worker and sets the pace. The pictures are the browser's own drawn frames, taken as they go by: stopping
// for a screenshot three times a power would cost three times as long.
// A power that cannot be reached costs its own pictures and no others.

export const POWER_SHOTS = Object.freeze([
  ...['rope', 'pull', 'shove', 'pin', 'bomb', 'telekinesis', 'plow'].flatMap(name => [1, 2, 3].map(i => `${name}-${i}`)),
  ...['overhead', 'chase'].flatMap(view => ['idle', 'sweep', 'lock', 'load'].map(what => `pointer-${what}-${view}`)),
]);

/** In the simulation worker. */
async function runPower([stage, args]) {
  const host = (await import(self.location.href)).currentWorkerHost?.();
  if (!host) throw new Error('no simulation host');
  return (await import(new URL('/scripts/ci/evidence/power-stage.mjs', self.location.origin).href))[stage](host, args);
}

/** In the page, once a frame: when it was drawn and which step of the simulation it was asked to show. */
const logFrames = () => {
  if (window.__sfFrameLog) return;
  const log = window.__sfFrameLog = [];
  const note = now => {
    const state = window.SF.state, shown = state.render?.frameRecord?.display?.presentedTimeS;
    log.push([performance.timeOrigin + now, Number.isFinite(shown) ? Math.round(shown * 60) : state.tick]);
    if (log.length > 400) log.splice(0, 200);
    requestAnimationFrame(note);
  };
  requestAnimationFrame(note);
};
const readFrames = () => ({ log: window.__sfFrameLog ?? [], screen: document.body.dataset.kScreen || '' });

/** In the page: where these points of the world are on the glass. */
const project = points => points.map(p => {
  const at = window.SF.ctx.helpers.worldToScreen({ x: p.x, y: 0, z: p.z }, {});
  return { x: Math.min(1200, Math.max(80, at.x)), y: Math.min(640, Math.max(90, at.y)) };
});

/**
 * Frame n of the log was noted before frame n was drawn, so it holds what frame n-1 showed. The browser's picture of
 * frame n-1 is stamped between the two. A stamp after the last note belongs to the last frame.
 */
export function stepOfPicture(log, atMs) {
  const next = log.findIndex(row => row[0] > atMs);
  return next < 0 ? log.at(-1)?.[1] : log[next][1];
}

/** The first picture at or past each step, never the same one twice while there are enough to go round. */
export function pickFrames(frames, log, from, steps) {
  const seen = frames.map(frame => ({ ...frame, step: stepOfPicture(log, frame.at) - from })).filter(frame => frame.step >= 0);
  let after = 0;
  return steps.map((want, i) => {
    const spare = seen.length - (steps.length - i);
    let at = seen.findIndex((frame, n) => n >= after && frame.step >= want);
    if (at < 0) at = seen.length - 1;
    at = Math.max(after, Math.min(at, spare));
    after = at + 1;
    return seen[Math.min(at, seen.length - 1)] ?? null;
  });
}

/** The browser's own frames, as it draws them. */
async function startRecorder(page) {
  const session = await page.context().newCDPSession(page);
  let frames = [];
  session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    frames.push({ at: (metadata.timestamp ?? Date.now() / 1000) * 1000, data });
    if (frames.length > 60) frames.shift();
  });
  await session.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  return {
    get count() { return frames.length; },
    get frames() { return frames; },
    clear() { frames = []; },
    async stop() { await session.send('Page.stopScreencast').catch(() => {}); await session.detach().catch(() => {}); },
  };
}

/**
 * `within` and `onPage` are live-moments' own timed calls, `shot` keeps a picture with its facts, `cards` takes the
 * first perk if a hand of cards is open. Every name ends as a picture or as a missing one.
 */
export async function livePowers(page, services) {
  const taken = new Set(), lost = new Set();
  const lose = name => { if (!taken.has(name) && !lost.has(name)) { lost.add(name); services.missing(name); } };
  try { await takePowers(page, { ...services, taken, lose }); } finally { POWER_SHOTS.forEach(lose); }
}

async function takePowers(page, { within, onPage, shot, cards, taken, lose, now = Date.now, log = console.log }) {
  const started = now();
  const inWorker = (stage, args, ms = 9_000) => within(ms, () => {
    const worker = page.workers().find(w => w.url().includes('wholeSimBrowserWorker'));
    if (!worker) throw Error('no simulation worker');
    return worker.evaluate(runPower, [stage, args]);
  });
  const wait = ms => page.waitForTimeout(ms);
  const keep = async (name, frame, facts) => {
    if (!frame) return;
    taken.add(name);
    await shot(name, facts, Buffer.from(frame.data, 'base64'));
  };
  await onPage(logFrames);
  const film = await startRecorder(page);
  let frameMs = 600;
  // Frames drawn since the last clear. Waiting on the film asks the page for nothing.
  const drawn = async (n, ms = 5_000) => {
    const stop = now() + ms;
    while (film.count < n && now() < stop) await wait(40);
  };
  /** So many steps of the simulation to each frame the browser manages. */
  const rate = steps => Math.min(1, Math.max(0.02, steps / 60 / (frameMs / 1000)));
  const mouse = at => within(4_000, () => page.mouse.move(at.x, at.y));
  const press = key => within(4_000, () => page.keyboard.press(key));

  const lay = async (name, pick, more = {}) => {
    const set = await inWorker('setPower', { name, ...more });
    await inWorker('pace', { scale: rate(3) });
    film.clear();
    await drawn(1);
    const at = await onPage(project, pick(set));
    await mouse(at[0]);
    film.clear();
    await drawn(2);
    return { set, at };
  };
  /** Press, follow what the game says came of it, and keep the frames that fall on those steps. */
  const play = async (names, event, steps, act, { perFrame = 6, keepSeen = false, facts = {} } = {}) => {
    film.clear();
    const done = inWorker('follow', { event, steps, slow: rate(3), scale: rate(perFrame), keep: keepSeen });
    done.catch(() => {});
    await act?.();
    const ran = await done;
    if (ran.missed) throw Error(`no ${ran.missed} (saw ${Object.keys(ran.seen).join(' ') || 'nothing'})`);
    const count = film.count;
    await drawn(count + 2, 3 * frameMs);
    const [{ log: rows, screen }, body] = await Promise.all([onPage(readFrames), inWorker('readPower')]);
    if (rows.length > 4) frameMs = Math.min(1500, Math.max(60, (rows.at(-1)[0] - rows.at(-5)[0]) / 4));
    const pictures = pickFrames(film.frames, rows, ran.from, steps);
    for (const [i, name] of names.entries()) {
      await keep(name, pictures[i], { step: pictures[i]?.step, fastest: body.fastest, alive: `${body.alive}/${body.of}`, ...facts });
    }
    if (screen === 'pilotCards') await cards();
    return body;
  };
  /** The frame on the glass now. */
  const still = async (name, facts, fresh = 2) => {
    film.clear();
    await drawn(fresh, 4 * frameMs);
    const body = await inWorker('readPower');
    await keep(name, film.frames.at(-1), { ...facts, lock: body.lock, held: body.held });
  };
  const scene = async (name, shots, take) => {
    const from = now();
    try { await take(); } catch (error) {
      log(`  swarm: ${name} stopped: ${String(error?.message || error).slice(0, 200)}`);
      await page.keyboard.up('KeyW').catch(() => {});
      await page.mouse.up({ button: 'right' }).catch(() => {});
    }
    shots.forEach(lose);
    log(`  swarm: ${name} took ${Math.round((now() - from) / 100) / 10} s, a frame ${Math.round(frameMs)} ms`);
  };
  const shots3 = name => [1, 2, 3].map(i => `${name}-${i}`);

  /** The swarm at rest beside the ship, thrown across the glass, and shut on an enemy. */
  const swarm = (view, first) => scene(`swarm ${view}`, ['idle', 'sweep', 'lock'].map(w => `pointer-${w}-${view}`), async () => {
    const { at: [, foe] } = await lay(view === 'chase' ? 'load' : 'swarm', set => [{ x: set.pilot.x + 90, z: set.pilot.z + 70 }, set.foes[0]], first);
    await inWorker('pace', { scale: rate(6) });
    await still(`pointer-idle-${view}`, {});
    film.clear();
    for (const u of [0, 0.35, 0.7]) await mouse({ x: 240 + 760 * u, y: 560 - 260 * u });
    await keep(`pointer-sweep-${view}`, film.frames.at(-1), {});
    await mouse({ x: foe.x + 12, y: foe.y + 8 });
    film.clear();
    await press('Tab');
    await drawn(3);
    await still(`pointer-lock-${view}`, {}, 1);
  });

  await scene('opening', [], async () => {
    await inWorker('setPower', { name: 'swarm', move: true });
    await wait(900);
    film.clear();
    await drawn(3, 6_000);
    const { log: rows, screen } = await onPage(readFrames);
    if (rows.length > 4) frameMs = Math.min(1500, Math.max(60, (rows.at(-1)[0] - rows.at(-5)[0]) / 4));
    if (screen === 'pilotCards') await cards();
  });
  await swarm('overhead');
  await scene('rope', [...shots3('rope'), 'pointer-load-overhead'], async () => {
    await lay('rope', set => [set.rocks[0]]);
    await play(shots3('rope'), 'rope:latched', [1, 7, 20], () => press('KeyF'), { perFrame: 4 });
    await still('pointer-load-overhead', {}, 1);
    await press('KeyF');
  });
  await scene('pull', shots3('pull'), async () => {
    await lay('pull', set => [{ x: set.pilot.x + 190, z: set.pilot.z - 50 }]);
    await play(shots3('pull'), 'pull', [2, 34, 72], () => press('Digit1'), { perFrame: 11 });
  });
  await scene('shove', shots3('shove'), async () => {
    await lay('shove', set => [set.foes[0]]);
    await play(shots3('shove'), 'shove', [2, 10, 26], () => press('Digit2'), { perFrame: 4 });
  });
  await scene('pin', shots3('pin'), async () => {
    await lay('pin', set => [set.foes[0]]);
    await play(['pin-1'], 'pin:cast', [3], () => press('Digit3'));
    await play(['pin-2', 'pin-3'], 'pin:held', [2, 26], null, { keepSeen: true, perFrame: 8 });
  });
  await scene('bomb', shots3('bomb'), async () => {
    await lay('bomb', set => [set.rocks[0]]);
    await play(['bomb-1'], 'bomb', [6], () => press('Digit4'));
    await inWorker('follow', { event: 'bomb:stuck', steps: [2], slow: rate(10), keep: true, ms: 5_000 });
    await play(['bomb-2', 'bomb-3'], 'bomb:blast', [2, 18], () => press('Digit4'), { perFrame: 5 });
  });
  await scene('telekinesis', shots3('telekinesis'), async () => {
    const { at } = await lay('telekinesis', set => [{ x: set.pilot.x + 85, z: set.pilot.z - 150 }, { x: set.pilot.x + 235, z: set.pilot.z - 35 },
      { x: set.pilot.x + 150, z: set.pilot.z - 90 }, { x: set.pilot.x + 290, z: set.pilot.z + 30 }]);
    await within(4_000, () => page.mouse.down({ button: 'right' }));
    await mouse(at[1]);
    await within(4_000, () => page.mouse.up({ button: 'right' }));
    await mouse(at[2]);
    film.clear();
    await within(4_000, () => page.mouse.down());
    await mouse(at[3]);
    await drawn(2);
    await keep('telekinesis-1', film.frames.at(-1), { boxed: true });
    await play(['telekinesis-2', 'telekinesis-3'], 'telekinesis:thrown', [3, 22], () => page.mouse.up(), { perFrame: 6 });
  });
  await scene('plow', shots3('plow'), async () => {
    await lay('plow', set => [set.foes[0]]);
    await page.keyboard.down('KeyW');
    await play(['plow-1'], 'rig', [3], () => press('Digit5'));
    await play(['plow-2'], 'rig:scooped', [24], null, { keepSeen: true, perFrame: 8 });
    await play(['plow-3'], 'rig', [7], () => press('Digit5'), { perFrame: 4 });
    await page.keyboard.up('KeyW');
  });
  await scene('third person', [], async () => {
    await press('Backslash');
    await inWorker('pace', { scale: 0.3 });
    await wait(1_500);
  });
  await swarm('chase');
  await scene('load in third person', ['pointer-load-chase'], async () => {
    await lay('load', set => [set.rocks[0]]);
    await play(['pointer-load-chase'], 'rope:latched', [14], () => press('KeyF'), { perFrame: 6 });
  });
  await press('Backslash').catch(() => {});
  await inWorker('strikePowers').catch(() => {});
  await film.stop();
  log(`  swarm: the powers took ${Math.round((now() - started) / 1000)} s`);
}
