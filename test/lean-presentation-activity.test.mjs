// Lean presentation, step D2: the render lane's activity frame is maintained on change (spawn,
// despawn, state change, a 64 wu cell crossing, a spent validity margin) instead of rescanning the
// mirrored world. Every test runs two mirrors of the same recorded states side by side: the oracle
// takes the full scan (ensureActivityClassified in full mode) and the candidate takes the lean pass
// (maintainPresentationActivity). Every body must carry the same classes and the published frame
// the same membership, at irregular call gaps like the renderer's.
import test from 'node:test';
import assert from 'node:assert/strict';

import { PRESENTATION_TIER } from '../src/world/activityClassification.js';
import {
  ensureActivityClassified,
  maintainPresentationActivity,
  getLeanPresentationActivityStats,
  isActivityPresentationMirror,
  registerActivityPresentationMirror,
  resetActivityRuntimeForRestore,
  setClassifyFrameQuietRetainForBench,
  setClassifyEarlyQuietLatchForBench,
  setClassifyFlyingRockRetainForBench,
  setClassifyRockVisitRetainForBench,
} from '../src/world/activityRuntime.js';
import { getActivityFrame, activityPresentationLean } from '../src/core/worldActivityManager.js';
import { resetRenderPathForTests } from '../src/runtime/renderPath.js';

const SKIP_STATE_KEYS = new Set([
  'entities', 'entityList', 'entityIndex', 'spatialHash', 'activityRuntime', 'camera',
  // The render lane has no physics authority; a mirror never sees these.
  'physics', 'physicsRuntime', 'physicsAuthority',
]);

/**
 * A main-lane-shaped mirror of a world: persistent row objects keyed by the source entity (a new
 * source object for an id is a new occupant, so a new row), the entity table registered as a
 * presentation mirror, render-local camera.
 */
function createMirror({ profileId } = {}) {
  const entities = new Map();
  const state = { entities, entityList: [], camera: { zoom: 144, tilt: 60 } };
  registerActivityPresentationMirror(entities);
  const rows = new Map();
  function sync(source, { zoom = 144 } = {}) {
    for (const key of Object.keys(source)) {
      if (!SKIP_STATE_KEYS.has(key)) state[key] = source[key];
    }
    state.runtime = profileId ? { ...(source.runtime || {}), profileId } : source.runtime;
    state.camera.zoom = zoom;
    entities.clear();
    state.entityList.length = 0;
    const seen = new Set();
    for (const e of source.entityList || []) {
      if (!e || e.alive === false) continue;
      let row = rows.get(e);
      if (!row) {
        row = {};
        rows.set(e, row);
      }
      seen.add(e);
      for (const key of Object.keys(e)) {
        if (key === '_physicsPartition' || key === 'activity' || key === 'pos' || key === 'vel') continue;
        row[key] = e[key];
      }
      if (!row.pos) row.pos = { x: 0, y: 0, z: 0 };
      row.pos.x = e.pos ? e.pos.x : 0;
      row.pos.z = e.pos ? e.pos.z : 0;
      if (!row.vel) row.vel = { x: 0, z: 0 };
      row.vel.x = e.vel ? e.vel.x || 0 : 0;
      row.vel.z = e.vel ? e.vel.z || 0 : 0;
      entities.set(e.id, row);
      state.entityList.push(row);
    }
    for (const key of [...rows.keys()]) if (!seen.has(key)) rows.delete(key);
    return state;
  }
  return { state, rows, sync };
}

function classOf(row) {
  const a = row.activity || {};
  return `${a.simTier}|${a.presentationTier}|${a.pinnedExact ? 1 : 0}|${(a.pins || []).join(',')}`;
}

function idSet(list) {
  return [...list].map((x) => (x && typeof x === 'object' ? x.id : x)).sort((a, b) => a - b).join(',');
}

function assertSameClasses(oracleState, leanState, oracleRt, leanRt, where) {
  assert.equal(leanState.entityList.length, oracleState.entityList.length, `${where}: roster`);
  for (let i = 0; i < oracleState.entityList.length; i++) {
    const o = oracleState.entityList[i];
    const l = leanState.entityList[i];
    assert.equal(l.id, o.id, `${where}: row order`);
    assert.equal(classOf(l), classOf(o), `${where}: body ${o.id} (${o.type}) classes`);
  }
  assert.equal(idSet(leanRt.glassIds), idSet(oracleRt.glassIds), `${where}: glass set`);
  assert.equal(idSet(leanRt.runwayIds), idSet(oracleRt.runwayIds), `${where}: runway set`);
  assert.equal(idSet(leanRt.exactIds), idSet(oracleRt.exactIds), `${where}: exact ids`);
  assert.equal(idSet(leanRt.nearIds), idSet(oracleRt.nearIds), `${where}: near ids`);
  assert.equal(idSet(leanRt.abstractIds), idSet(oracleRt.abstractIds), `${where}: abstract ids`);
  assert.equal(idSet(leanRt.dormantIds), idSet(oracleRt.dormantIds), `${where}: dormant ids`);
  assert.equal(idSet(leanRt.physicsStatics), idSet(oracleRt.physicsStatics), `${where}: static lane`);
  assert.equal(idSet(leanRt.physicsDynamics), idSet(oracleRt.physicsDynamics), `${where}: dynamic lane`);
  assert.deepEqual({ ...leanRt.counts }, { ...oracleRt.counts }, `${where}: counts`);
  assert.equal(idSet(leanRt.activeAiEntities), idSet(oracleRt.activeAiEntities), `${where}: AI owner view`);
  assert.equal(idSet(leanRt.activeTrafficEntities), idSet(oracleRt.activeTrafficEntities), `${where}: traffic view`);
}

/**
 * The oracle: the full scan with every retain shortcut off, so each body takes a fresh full
 * evaluation every pass. (The retains are proven equal to that; the oracle does not lean on them.)
 */
function fullScan(state) {
  setClassifyFrameQuietRetainForBench(false);
  setClassifyEarlyQuietLatchForBench(false);
  setClassifyFlyingRockRetainForBench(false);
  setClassifyRockVisitRetainForBench(false);
  try {
    return ensureActivityClassified(state);
  } finally {
    setClassifyFrameQuietRetainForBench(true);
    setClassifyEarlyQuietLatchForBench(true);
    setClassifyFlyingRockRetainForBench(true);
    setClassifyRockVisitRetainForBench(true);
  }
}

// --- Synthetic world -------------------------------------------------------------------------------

function rock(id, x, z, extras = {}) {
  return {
    id, type: 'asteroid', alive: true, collides: true, radius: extras.radius ?? 10,
    pos: { x, y: 0, z }, vel: { x: extras.vx || 0, z: extras.vz || 0 }, rot: 0, angVel: 0,
    data: { fieldId: 'field_a', ...(extras.data || {}) }, flags: {},
  };
}

function craft(id, x, z, extras = {}) {
  return {
    id, type: 'ship', alive: true, collides: true, radius: 8, team: extras.team ?? 2,
    isPlayer: extras.isPlayer === true, maxSpeed: extras.maxSpeed,
    pos: { x, y: 0, z }, vel: { x: extras.vx || 0, z: extras.vz || 0 }, rot: 0, angVel: 0,
    data: { ...(extras.data || {}) }, flags: {},
  };
}

function syntheticWorld() {
  const list = [craft(1, 0, 0, { isPlayer: true, team: 1, maxSpeed: 180 })];
  let id = 2;
  // A drifting field from deep inside the glass out past the prefetch disc, plus far wrecks.
  for (let gx = -12; gx <= 12; gx++) {
    for (let gz = -8; gz <= 8; gz++) {
      const x = gx * 97 + ((gx * 31 + gz * 17) % 23);
      const z = gz * 89 + ((gx * 13 - gz * 7) % 19);
      const drift = (gx + gz) % 3 === 0;
      list.push(rock(id++, x, z, { vx: drift ? ((gx % 5) - 2) * 3 : 0, vz: drift ? ((gz % 4) - 1.5) * 2 : 0 }));
    }
  }
  for (let i = 0; i < 12; i++) {
    list.push(rock(id++, 4000 + i * 300, -2500 + i * 200, { data: { itinerary: { leg: i } } }));
  }
  // A few NPC craft (always evaluated) and a big-hulled station-like body.
  list.push(craft(id++, 220, 40, { vx: -20 }));
  list.push(craft(id++, -600, 300, { vx: 15, vz: -10, data: { trafficRole: 'hauler' } }));
  list.push({
    id: id++, type: 'station', alive: true, radius: 30, pos: { x: 900, y: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, data: { dockRadius: 80 }, flags: {}, physicsBody: { dynamic: false },
  });
  const entities = new Map(list.map((e) => [e.id, e]));
  return {
    tick: 0, simTime: 0, playerId: 1, mode: 'flight',
    settings: { video: { fov: 50 } }, world: { currentSectorId: 'sector_a' },
    combat: {}, player: {}, entities, entityList: list, nextId: id,
  };
}

function stepSynthetic(world, dt, playerVel) {
  world.tick += 1;
  world.simTime = world.tick / 60;
  for (const e of world.entityList) {
    if (!e.alive) continue;
    if (e.isPlayer) {
      e.vel.x = playerVel.x;
      e.vel.z = playerVel.z;
    }
    e.pos.x += (e.vel.x || 0) * dt;
    e.pos.z += (e.vel.z || 0) * dt;
  }
}

function runPair(world, script) {
  const oracle = createMirror({ profileId: 'oracle-full' });
  const lean = createMirror();
  let oracleVisits = 0;
  let passes = 0;
  const gaps = [1, 4, 3, 6, 2, 5, 4, 1, 7, 3];
  let g = 0;
  let nextAt = 1;
  for (let t = 1; t <= script.ticks; t++) {
    script.step(world, t);
    if (t < nextAt) continue;
    nextAt = t + gaps[g++ % gaps.length];
    const zoom = script.zoom ? script.zoom(t) : 144;
    script.beforeSync?.(world, t, oracle, lean);
    oracle.sync(world, { zoom });
    lean.sync(world, { zoom });
    script.afterSync?.(world, t, oracle, lean);
    const oracleRt = fullScan(oracle.state);
    const leanRt = maintainPresentationActivity(lean.state);
    assert.notEqual(oracleRt.classifyMode, 'incremental', 'the oracle is the full scan');
    oracleVisits += oracleRt.classifyVisits;
    passes++;
    assertSameClasses(oracle.state, lean.state, oracleRt, leanRt, `tick ${t}`);
    script.observe?.(t, lean.state);
  }
  return { oracle, lean, oracleVisits, passes, stats: getLeanPresentationActivityStats(lean.state) };
}

test('lean activity: same classes as the full scan while the player flies through a drifting field', () => {
  const world = syntheticWorld();
  const result = runPair(world, {
    ticks: 900,
    step(w, t) {
      // Cruise, a fast transit, a hard reverse, then parked.
      const v = t < 200 ? { x: 40, z: 10 } : t < 420 ? { x: 260, z: -60 } : t < 640 ? { x: -220, z: 90 } : { x: 0, z: 0 };
      stepSynthetic(w, 1 / 60, v);
    },
  });
  const { stats, passes } = result;
  assert.equal(stats.reseeds, 1, 'one load reseed, nothing else');
  assert.ok(stats.settled > stats.evaluated * 2,
    `most body-passes must be skipped as settled (settled ${stats.settled}, evaluated ${stats.evaluated})`);
  // Quiet parked tail: almost nothing re-evaluates.
  assert.ok(stats.evaluated < result.oracleVisits / 2, 'lean evaluates far fewer bodies than the full scan visits');
  assert.ok(passes > 150);
});

test('lean activity: camera zoom, sector change, restore, spawns, despawns and id reuse', () => {
  const world = syntheticWorld();
  const result = runPair(world, {
    ticks: 700,
    zoom(t) {
      if (t < 150) return 144;
      if (t < 200) return 144 + (t - 150) * 2; // zoom ease: every margin re-measured
      return 244;
    },
    step(w, t) {
      stepSynthetic(w, 1 / 60, { x: 90, z: 30 });
      if (t === 120) {
        // Despawn a near rock, spawn two new ones (one right on the glass edge band).
        const gone = w.entityList.find((e) => e.type === 'asteroid' && Math.abs(e.pos.x - w.entities.get(1).pos.x) < 200);
        gone.alive = false;
        w.entityList.splice(w.entityList.indexOf(gone), 1);
        w.entities.delete(gone.id);
        for (const e of [rock(w.nextId++, 300, 150), rock(w.nextId++, 160, -95)]) {
          w.entityList.push(e);
          w.entities.set(e.id, e);
        }
      }
      if (t === 260) {
        // Id reuse: a new occupant takes a live rock's id (a new object under the same id).
        const old = w.entityList.find((e) => e.type === 'asteroid' && e.alive);
        const reborn = rock(old.id, old.pos.x + 40, old.pos.z - 30);
        old.alive = false;
        w.entityList[w.entityList.indexOf(old)] = reborn;
        w.entities.set(reborn.id, reborn);
      }
      if (t === 330) w.world = { currentSectorId: 'sector_b' };
      if (t === 480) {
        // A far, parked rock gains a mission pin in place (a vitals fold writes into the same
        // data object): no new object, no movement, no fact names it.
        const r = w.entityList.find((e) => e.type === 'asteroid' && e.alive && e.pos.x > 2000);
        r.data.missionId = 'job:test';
        w.missionRock = r.id;
      }
    },
    afterSync(w, t, oracle, lean) {
      if (t >= 400 && !w.redelivered) {
        w.redelivered = true;
        // A re-delivered spawn: the mirror row's stamp becomes a stub and its data a fresh clone.
        for (const m of [oracle, lean]) {
          const row = m.state.entityList[5];
          row.activity = { presentationTier: 0 };
          row.data = { ...row.data };
        }
      }
      if (t >= 560 && !w.restored) {
        w.restored = true;
        resetActivityRuntimeForRestore(oracle.state);
        resetActivityRuntimeForRestore(lean.state);
      }
    },
  });
  const { stats } = result;
  assert.ok(result.lean.state.entities.get(world.missionRock).activity.pins.includes('MISSION_CRITICAL'),
    'the far rock took its mission pin');
  assert.ok(stats.reseeds >= 3, `load + sector change + restore reseed (got ${stats.reseeds})`);
  assert.ok(stats.spawns > 0 && stats.despawns > 0);
});

test('lean activity: a durable world record that appears for a parked body wakes it', () => {
  const world = syntheticWorld();
  const far = world.entityList.filter((e) => e.type === 'asteroid' && e.data.itinerary);
  // Two far parked wrecks carry record ids; their records arrive later in the mirrored bag.
  const a = far[0];
  const b = far[1];
  a.data.worldRecordId = 'rec:a';
  b.data.worldRecordId = 'rec:b';
  delete a.data.itinerary;
  delete b.data.itinerary;
  world.world = { currentSectorId: 'sector_a', records: { byId: {} } };
  const tiers = [];
  runPair(world, {
    ticks: 300,
    step(w, t) {
      stepSynthetic(w, 1 / 60, { x: 0, z: 0 });
      // In place, as the mirror folds the world records: one due now, one due later.
      if (t === 100) w.world.records.byId['rec:a'] = { id: 'rec:a', nextEventAtT: 0 };
      if (t === 150) w.world.records.byId['rec:b'] = { id: 'rec:b', nextEventAtT: 4 };
    },
    observe(t, state) {
      const tier = state.entities.get(a.id).activity.simTier;
      if (tiers[tiers.length - 1] !== tier) tiers.push(tier);
    },
  });
  assert.ok(tiers.length >= 2, `the due record moved the parked wreck's class (${tiers.join(' -> ')})`);
});

test('lean activity: a pin fact and its timed expiry reach a body that never moves', () => {
  const world = syntheticWorld();
  const victim = world.entityList.find((e) => e.type === 'asteroid' && !e.vel.x && !e.vel.z
    && Math.hypot(e.pos.x, e.pos.z) > 1000 && !e.data.itinerary);
  const events = [];
  const combat = (extra = {}) => ({ trace: { events: events.slice() }, ...extra });
  world.combat = combat();
  const seenPins = new Set();
  let finalPins = null;
  runPair(world, {
    observe(t, state) {
      const pins = state.entities.get(victim.id).activity.pins;
      for (const p of pins) seenPins.add(p);
      finalPins = pins.join(',');
    },
    ticks: 400,
    step(w, t) {
      stepSynthetic(w, 1 / 60, { x: 0, z: 0 });
      if (t === 60) {
        // Player damages a far, parked rock: it pins exact for DAMAGE_PIN_S, then expires on time.
        events.push({ kind: 'damage', attackerId: 1, targetId: victim.id, tick: w.tick });
        w.combat = combat();
      }
      // The player's missile lock names it (a state change on the player, not on the body).
      if (t === 90) w.entities.get(1).data.combat = { lockTarget: victim.id };
      if (t === 120) delete w.entities.get(1).data.combat;
    },
  });
  assert.ok(seenPins.has('RECENTLY_DAMAGED_BY_PLAYER'), `damage pin reached the parked body (${[...seenPins]})`);
  assert.ok(seenPins.has('CURRENT_TARGET'));
  assert.equal(finalPins, '', 'the pins expired on time with nothing moving');
});

test('lean activity: a body crossing the glass edge inside one 64 wu cell flips exactly when the scan does', () => {
  const world = syntheticWorld();
  const mover = rock(world.nextId++, 0, 0, { vx: 6, vz: 0 });
  world.entityList.push(mover);
  world.entities.set(mover.id, mover);
  const oracle = createMirror({ profileId: 'oracle-full' });
  const lean = createMirror();
  const probe = createMirror({ profileId: 'oracle-full' });
  probe.sync(world);
  const glassHalfX = fullScan(probe.state).glassHalfX;
  // Park the mover a hair inside the glass edge; it drifts out at 6 wu/s.
  mover.pos.x = glassHalfX + mover.radius - 4;
  let flipped = false;
  for (let t = 1; t <= 120; t++) {
    stepSynthetic(world, 1 / 60, { x: 0, z: 0 });
    oracle.sync(world);
    lean.sync(world);
    const oracleRt = fullScan(oracle.state);
    const leanRt = maintainPresentationActivity(lean.state);
    assertSameClasses(oracle.state, lean.state, oracleRt, leanRt, `tick ${t}`);
    if (lean.state.entities.get(mover.id).activity.presentationTier !== PRESENTATION_TIER.R0_GLASS) flipped = true;
  }
  assert.equal(flipped, true, 'the mover left the glass');
});

test('lean activity: an id admitted into the published runway set between passes is dropped like a rebuild', () => {
  const world = syntheticWorld();
  const lean = createMirror();
  lean.sync(world);
  const rt = maintainPresentationActivity(lean.state);
  rt.runwayIds.add(987654);
  stepSynthetic(world, 1 / 60, { x: 30, z: 0 });
  lean.sync(world);
  maintainPresentationActivity(lean.state);
  assert.equal(rt.runwayIds.has(987654), false);
});

test('lean activity gate: only the render mirror under the lean path takes it; the sim never does', () => {
  const prior = process.env.SF_RENDER_PATH;
  try {
    const world = syntheticWorld();
    const mirror = createMirror();
    mirror.sync(world);
    assert.equal(isActivityPresentationMirror(mirror.state), true);
    assert.equal(isActivityPresentationMirror(world), false);

    process.env.SF_RENDER_PATH = 'lean';
    resetRenderPathForTests();
    assert.equal(activityPresentationLean(mirror.state), true);
    assert.equal(activityPresentationLean(world), false, 'the authoritative world keeps the full pass');
    assert.match(getActivityFrame(mirror.state).classifyMode, /^lean/);
    assert.doesNotMatch(getActivityFrame(world).classifyMode, /^lean/);

    process.env.SF_RENDER_PATH = 'legacy';
    resetRenderPathForTests();
    const legacyMirror = createMirror();
    legacyMirror.sync(world);
    assert.equal(activityPresentationLean(legacyMirror.state), false);
    assert.doesNotMatch(getActivityFrame(legacyMirror.state).classifyMode, /^lean/);
  } finally {
    if (prior === undefined) delete process.env.SF_RENDER_PATH;
    else process.env.SF_RENDER_PATH = prior;
    resetRenderPathForTests();
  }
});

// --- Recorded states from the real game -----------------------------------------------------------

/**
 * Boot the headless game, fly a seeded pattern (thrust, reverse, sweep the aim, fire in bursts),
 * and at irregular gaps mirror the world into both lanes and compare. Returns the lean counters.
 */
async function recordedRun({ swarm, ticks, startAt }) {
  const { bootHeadlessGame, BotInputBridge } = await import('../src/testing/bots/harness.js');
  const rt = await bootHeadlessGame({ seed: 73311, swarm });
  try {
    const bridge = new BotInputBridge(rt);
    const oracle = createMirror({ profileId: 'oracle-full' });
    const lean = createMirror();
    const gaps = [1, 4, 3, 6, 2, 4];
    let g = 0;
    let nextAt = startAt;
    let passes = 0;
    let oracleVisits = 0;
    for (let t = 0; t < ticks; t++) {
      const a = t / 40;
      bridge.apply({
        keys: new Set(t % 240 < 160 ? ['KeyW'] : ['KeyS']),
        aim: { x: Math.cos(a) * 300, z: Math.sin(a) * 300 },
        fire: t % 90 < 60,
      });
      rt.step(1 / 60);
      bridge.drainActionReceipts();
      if (t < nextAt) continue;
      nextAt = t + gaps[g++ % gaps.length];
      // A short zoom ease mid-run re-measures every margin.
      const zoom = t > startAt + 120 && t < startAt + 150 ? 144 + (t - startAt - 120) * 2 : 144;
      oracle.sync(rt.state, { zoom });
      lean.sync(rt.state, { zoom });
      const oracleRt = fullScan(oracle.state);
      const leanRt = maintainPresentationActivity(lean.state);
      oracleVisits += oracleRt.classifyVisits;
      passes++;
      assertSameClasses(oracle.state, lean.state, oracleRt, leanRt, `${swarm ? 'swarm' : 'adventure'} tick ${t}`);
    }
    bridge.releaseAll();
    const stats = getLeanPresentationActivityStats(lean.state);
    const counts = getActivityFrame(lean.state).counts;
    return { stats, passes, oracleVisits, counts };
  } finally {
    rt.dispose();
  }
}

test('lean activity: same classes as the full scan over a recorded Swarm fight', async () => {
  const { stats, passes, oracleVisits, counts } = await recordedRun({ swarm: true, ticks: 480, startAt: 30 });
  assert.ok(passes > 100);
  assert.ok(stats.evaluated < oracleVisits / 2,
    `lean re-evaluates a fraction of what the scan visits (lean ${stats.evaluated}, scan ${oracleVisits})`);
  // The classes are real: the fight has exact / near and glass bodies.
  assert.ok(counts.s0 + counts.s1 > 0 && counts.r0 > 0);
});

test('lean activity: same classes as the full scan over a recorded Adventure flight', async () => {
  const { stats, passes, oracleVisits, counts } = await recordedRun({ swarm: false, ticks: 300, startAt: 20 });
  assert.ok(passes > 60);
  assert.ok(stats.evaluated < oracleVisits, `lean ${stats.evaluated}, scan ${oracleVisits}`);
  assert.ok(counts.s0 + counts.s1 > 0 && counts.r0 > 0);
});
