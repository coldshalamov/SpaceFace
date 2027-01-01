// A few more pictures from the two launches the boot job already makes, taken once the door has passed: things that are
// written in the simulation worker and drawn on the page, which no replay or UI bench can show crossing between them.
// They are pictures to look at, never a verdict. Whatever goes wrong here is a missing picture, and the door still passed.
// The stages are in live-stage.mjs. test/live-moments-stage.test.mjs runs them without a browser.
import { withPlaywrightDeadline } from '../../lib/playwrightCspPolling.mjs';
import { takeFirstSwarmPerk } from '../../lib/titleRoute.mjs';
import { livePowers } from './live-powers.mjs';

/** All the time a door may spend on its extra pictures: under eight minutes for both, of the job's thirty. Room for
 * every moment to run to its own limit, so that a slow one never takes the time of the next. */
export const MOMENTS_MS = Object.freeze({ adventure: 164_000, swarm: 297_000 });
// The films (power-sets.mjs) come first and have 178 s between them. The stills of the other powers have the rest.
const POWERS_MS = 260_000;
const CLOCK = 'evidence-moment';

/** In the simulation worker. */
async function runStage(stage) {
  const host = (await import(self.location.href)).currentWorkerHost?.();
  if (!host) throw new Error('no simulation host');
  return (await import(new URL('/scripts/ci/evidence/live-stage.mjs', self.location.origin).href))[stage](host);
}

/** In the page: the clock the player's own slow time uses. */
const setClock = ([source, scale]) => {
  if (scale == null) window.SF.timeEffects.clear(source);
  else window.SF.timeEffects.set(source, { scale });
};

/** In the page: the picture has reached this step of the simulation. */
const atStep = tick => window.SF.state.tick >= tick;

const readSpeed = () => {
  const s = window.SF.state, p = s.entities.get(s.playerId);
  return { speed: Math.round(Math.hypot(p?.vel?.x || 0, p?.vel?.z || 0)), top: Math.round(p?.maxSpeed || 0) };
};

/** In the page: every staged body has a model, and none is still loading one. */
const modelsReady = ids => ids.every(id => {
  const root = window.SF.state.render?._meshes?.get(id);
  if (!root) return false;
  let ready = true;
  root.traverse(node => { if (/await|load|compil/.test(node.userData?.authoredAssetState || '')) ready = false; });
  return ready;
});

/** The names of the staged bodies that still have no finished model. */
const modelsMissing = named => {
  const meshes = window.SF.state.render?._meshes;
  return Object.keys(named).filter(name => {
    const root = meshes?.get(named[name]);
    let ready = !!root;
    root?.traverse(node => { if (/await|load|compil/.test(node.userData?.authoredAssetState || '')) ready = false; });
    return !ready;
  }).join(' ');
};

const aimAndZoom = async ([id, zoom]) => {
  const { state, bus } = window.SF;
  if (id != null) (await import('/src/core/simLaneCommands.js')).laneInputWrite(state, 'player.targetId', id);
  const before = state.camera.zoom;
  if (zoom) bus.emit('camera:zoom', { delta: zoom - before });
  return before;
};

/** In the page: the staged bodies that the picture does not show, so that no fact is printed for a body out of sight. */
const outOfFrame = ids => {
  const { state, ctx } = window.SF;
  return Object.keys(ids).filter(name => {
    const pos = state.entities.get(ids[name])?.pos;
    return !pos || !ctx.helpers.worldToScreen({ x: pos.x, y: 0, z: pos.z }, {}).onScreen;
  }).join(' ');
};

/** What the page's own copies say, beside what the worker holds. */
const readPage = ids => {
  const { state } = window.SF, of = id => state.entities.get(ids[id])?.data;
  const hull = state.entities.get(state.playerId)?.data?.livingHull;
  return { bomb: of('bomb')?.phase, primed: of('primed')?.phase, mineArmed: of('mine')?.armed === true,
    chargeOn: of('charge')?.hostId === ids.foe, chargeArmed: of('charge')?.armed === true,
    kills: hull?.killTally ?? 0, scars: hull?.scars?.length ?? 0 };
};

export async function liveMoments(page, mode, evidence, { now = Date.now } = {}) {
  if (!MOMENTS_MS[mode]) return;
  const last = now() + MOMENTS_MS[mode];
  let end = last;
  const wait = ms => page.waitForTimeout(ms);
  const within = (ms, operation) => {
    const left = Math.min(ms, end - now());
    if (left <= 0) return Promise.reject(Error('out of time'));
    return withPlaywrightDeadline(left, () => Error('out of time'), operation);
  };
  const onPage = (fn, arg, ms = 8_000) => within(ms, () => page.evaluate(fn, arg));
  const inWorker = (stage, ms = 12_000) => within(ms, () => {
    const worker = page.workers().find(w => w.url().includes('wholeSimBrowserWorker'));
    if (!worker) throw Error('no simulation worker');
    return worker.evaluate(runStage, stage);
  });
  const until = async (fn, arg, ms) => {
    const stop = Math.min(end, now() + ms);
    while (now() < stop) {
      if (await onPage(fn, arg)) return true;
      await wait(250);
    }
    return false;
  };
  const shot = (stage, facts) => evidence.moment(page, stage, facts, Math.max(1, end - now()));
  // One moment that cannot be reached costs its own pictures and no others.
  const moment = async (stages, ms, take) => {
    const taken = new Set();
    end = Math.min(last, now() + ms);
    try { await take(async (stage, facts) => { taken.add(stage); await shot(stage, facts); }); }
    catch (error) {
      for (const stage of stages) if (!taken.has(stage)) evidence.missing(stage);
      console.warn(`  ${mode}: ${stages[0] ?? 'this part'} stopped: ${String(error?.message || error).slice(0, 200)}`);
    }
  };

  // One of the pilot's moves as two or three frames a few steps apart. The move itself is flown in the worker on the
  // pilot's own keys. The clock is slowed first, so that a step lasts longer than a software frame.
  const burst = async (take, name, act, seen, steps) => {
    await onPage(setClock, [CLOCK, 0.04]);
    await wait(600);
    await inWorker(act);
    let read = await inWorker('readTrick');
    const stop = Math.min(end, now() + 12_000);
    while (!read[seen] && now() < stop) { await wait(150); read = await inWorker('readTrick'); }
    if (!read[seen]) throw Error(`no ${seen} happened`);
    const { tick, ...facts } = read[seen];
    for (const [i, step] of steps.entries()) {
      await until(atStep, tick + step, 6_000);
      read = await inWorker('readTrick');
      await take(`${name}-${i + 1}`, { step: read.tick - tick, speed: read.speed, ...facts });
    }
  };
  const settle = async () => {
    await inWorker('handsOff').catch(() => {});
    await onPage(setClock, [CLOCK, null]).catch(() => {});
  };

  if (mode === 'adventure') {
    await moment(['full-speed'], 16_000, async take => {
      await page.keyboard.down('KeyW');
      try {
        await until(() => {
          const s = window.SF.state, p = s.entities.get(s.playerId);
          return Math.hypot(p?.vel?.x || 0, p?.vel?.z || 0) >= p?.maxSpeed * 0.95;
        }, undefined, 9_000);
        // Dust lives for under a second and is left out of any frame longer than a quarter of one. A quarter of
        // the speed of time gives a software renderer the short frames a player's machine has.
        await onPage(setClock, [CLOCK, 0.25]);
        await wait(3_500);
        await take('full-speed', await onPage(readSpeed));
      } finally { await page.keyboard.up('KeyW').catch(() => {}); }
    });
    await moment(['kick-1', 'kick-2', 'kick-3'], 20_000, async take => {
      try {
        await onPage(setClock, [CLOCK, null]);
        await inWorker('readyKick');
        await wait(700);
        await burst(take, 'kick', 'kick', 'kick', [1, 4, 9]);
      } finally { await settle(); }
    });
    await moment(['sling-1', 'sling-2', 'sling-3'], 34_000, async take => {
      try {
        await inWorker('windSling', 20_000);
        await burst(take, 'sling', 'letSling', 'sling', [1, 4, 10]);
      } finally { await settle(); }
    });
    // The camera comes closer on the clock of the game, so this one is taken at the ordinary pace, before the fight.
    await moment(['hull-marks'], 10_000, async take => {
      await onPage(setClock, [CLOCK, null]);
      await inWorker('stageMarks');
      const zoom = await onPage(aimAndZoom, [null, 62]);
      try {
        await wait(2_500);
        const [worker, { kills, scars }] = [await inWorker('readFight'), await onPage(readPage, {})];
        const lost = [worker.kills !== kills && 'kills', worker.scars !== scars && 'scars'].filter(Boolean).join(' ');
        await take('hull-marks', { kills, scars, ...(lost && { lost }) });
      } finally { await onPage(aimAndZoom, [null, zoom]).catch(() => {}); }
    });
    // The wait for models always leaves the time that the rest needs. A body still without its model is named under
    // the picture, which is taken all the same.
    await moment(['ordnance'], 25_000, async take => {
      await onPage(setClock, [CLOCK, 0.05]);
      const { ids } = await inWorker('stageFight');
      // Long enough for the charge to stick, then nearly still: the raider must not fly out while its model loads.
      await wait(1_500);
      await onPage(setClock, [CLOCK, 0.01]);
      const loaded = await until(modelsReady, Object.values(ids), Math.max(0, end - now() - 16_000));
      const waiting = loaded ? '' : await onPage(modelsMissing, ids);
      await onPage(aimAndZoom, [ids.foe, 0]);
      await wait(1_000);
      await inWorker('primeBomb');
      // The warning is under a fifth of a second, held here for the length of a software frame. At this pace the
      // worker steps less than once a second. Look for the warning, do not guess when it lands.
      await until(id => window.SF.state.entities.get(id)?.data?.phase === 'warning', ids.primed, 4_000);
      const [worker, drawn] = [await inWorker('readFight'), await onPage(readPage, ids)];
      const lost = Object.keys(worker).filter(key => worker[key] !== drawn[key]), unseen = await onPage(outOfFrame, ids);
      await take('ordnance', { ...drawn, ...(unseen && { outOfFrame: unseen }), ...(waiting && { modelsLoading: waiting }), ...(lost.length && { lost: lost.join(' ') }) });
    });
    // After the marks on the pilot's own hull, because this one puts him in another.
    await moment(['ram-1', 'ram-2', 'ram-3'], 34_000, async take => {
      try {
        await onPage(setClock, [CLOCK, null]);
        await onPage(aimAndZoom, [null, 170]);
        await inWorker('runUpAtlas', 20_000);
        await burst(take, 'ram', 'setRow', 'ram', [1, 6, 14]);
      } finally { await settle(); }
    });
  }

  // Swarm only: the first ram and kills, timed in the worker before anything else is staged and printed under the
  // opening picture of Run Over. A failure here costs nothing but the reading.
  const cards = async () => {
    // The round may have been won meanwhile, and a hand of cards holds the clock.
    if (await onPage(() => document.body.dataset.kScreen || '') === 'pilotCards') await takeFirstSwarmPerk(page, Date.now() + 8_000);
  };
  let timed;
  if (mode === 'swarm') {
    await moment([], 12_000, async () => {
      await onPage(setClock, [CLOCK, null]);
      await cards();
      timed = await inWorker('timeKills');
      console.log(`  swarm: simulation step times, ms: ${JSON.stringify(timed)}`);
    });
    await moment([], POWERS_MS, async () => {
      await livePowers(page, { within, onPage, cards, now, missing: stage => evidence.missing(stage),
        shot: (stage, facts, png) => evidence.moment(page, stage, facts, Math.max(1, end - now()), png) });
    });
  }

  // The screen as it opens, which was once black, then as it is read. Slow time would hold the blast before it.
  const [opening, settled, screen] = mode === 'swarm'
    ? ['run-over-opening', 'run-over', 'crucibleResults'] : ['ship-lost-opening', 'ship-lost', 'gameOver'];
  await moment([opening, settled], 25_000, async take => {
    await onPage(setClock, [CLOCK, null]);
    await cards();
    // A run may even be over already.
    if (await onPage(() => document.body.dataset.kScreen || '') !== screen) await inWorker('killPilot');
    if (!await until(name => document.body.dataset.kScreen === name, screen, 15_000)) throw Error(screen + ' never opened');
    await take(opening, timed);
    await wait(3_000);
    await take(settled);
  });
}
