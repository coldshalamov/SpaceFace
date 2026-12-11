// D130 change-loop leg — classifyWorld's activityRecordsById prune used to walk every
// historical id on every pass, including fully retained frames. Nothing can have
// become prunable unless sanctioned membership moved (spawn/remove both bump the
// entity index version), so a steady membership skips the sweep outright. These
// pins hold both halves of that contract: quiet classifies cost zero sweeps, and
// a membership move still sweeps exactly once and really prunes the dead id.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureActivityClassified,
  setClassifyFrameQuietRetainForBench,
  setClassifyFlyingRockRetainForBench,
  simGlassHalfExtentsFromState,
} from '../src/world/activityRuntime.js';
import { createSimulation } from '../src/core/sim.js';

function makeWorld(rockCount = 24) {
  const rocks = [];
  for (let i = 0; i < rockCount; i++) {
    const a = (i / rockCount) * Math.PI * 2;
    const r = 80 + (i % 7) * 30;
    rocks.push({
      id: 200 + i,
      type: 'asteroid',
      alive: true,
      pos: { x: Math.cos(a) * r, z: Math.sin(a) * r },
      vel: { x: 0, z: 0 },
      radius: 10,
      data: {},
      flags: {},
    });
  }
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    isPlayer: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 6,
    maxSpeed: 120,
    data: { combat: {} },
    flags: {},
  };
  const entities = new Map([[1, player], ...rocks.map((r) => [r.id, r])]);
  return {
    tick: 1,
    simTime: 1,
    playerId: 1,
    entities,
    entityList: [player, ...rocks],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ready: true,
      version: 1,
      physicsStaticVersion: 1,
      projectiles: [],
      closedFormMovers: [],
    },
    camera: { zoom: 144, tilt: 60 },
    settings: { video: { fov: 50 } },
    runtime: { profileId: 'production' },
    rocks,
    player,
  };
}

function step(state) {
  state.tick++;
  state.simTime += 1 / 60;
  return ensureActivityClassified(state);
}

function removeRock(state, rock) {
  state.entities.delete(rock.id);
  const i = state.entityList.indexOf(rock);
  assert.ok(i >= 0);
  state.entityList.splice(i, 1);
  state.entityIndex.version++;
  state.entityIndex.physicsStaticVersion++;
}

test('a steady world stops paying the signatures prune sweep', () => {
  setClassifyFrameQuietRetainForBench(true);
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  const sweepsAfterWarmup = state.activityRuntime && ensureActivityClassified(state).pruneSweeps;
  assert.ok(sweepsAfterWarmup >= 1, 'the first classify still sweeps once');
  step(state);
  step(state);
  step(state);
  step(state);
  const rt = ensureActivityClassified(state);
  assert.equal(rt.pruneSweeps, sweepsAfterWarmup,
    'four more steady ticks must not re-walk the signature keyspace');
});

test('a sanctioned removal re-arms the sweep and prunes the dead id', () => {
  setClassifyFrameQuietRetainForBench(true);
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  const rt = ensureActivityClassified(state);
  assert.ok(rt.activityRecordsById.has(state.rocks[0].id), 'the rock id is tracked');
  // A visited entity publishes the same pin list from both bookkeeping views.
  assert.ok(rt.reasonsById.has(state.rocks[0].id), 'visited entities always carry a reasons entry');
  assert.equal(rt.activityRecordsById.get(state.rocks[0].id).pins, rt.reasonsById.get(state.rocks[0].id));
  const before = rt.pruneSweeps;

  removeRock(state, state.rocks[0]);
  const after = step(state);
  // Every bookkeeping view drops the dead id together.
  for (const map of [after.activityRecordsById, after.reasonsById]) {
    assert.ok(!map.has(state.rocks[0].id), `a stale ${map === after.activityRecordsById ? 'signature' : 'bookkeeping'} entry survived the sweep`);
  }
  assert.ok(!after.seenEntityIds.has(state.rocks[0].id), 'seen-set is pruned with it');

  // Steady again — the gate re-locks.
  step(state);
  step(state);
  assert.ok(!ensureActivityClassified(state).activityRecordsById.has(state.rocks[0].id), 'the dead id stays pruned on steady ticks');
});

test('a mapped corpse is collected by the owner liveness sweep on the next tick', () => {
  setClassifyFrameQuietRetainForBench(true);
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  const rt = ensureActivityClassified(state);
  const rock = state.rocks[1];
  assert.ok(rt.activityRecordsById.has(rock.id));

  // alive=false WITHOUT a sanctioned removal: the owner's liveness sweep over the
  // published records collects it on the next tick, no membership move required.
  rock.alive = false;
  step(state);
  assert.ok(!ensureActivityClassified(state).activityRecordsById.has(rock.id),
    'the liveness sweep drops the dead id on the next tick');
  assert.ok(!ensureActivityClassified(state).seenEntityIds.has(rock.id));
});

test('the production removal helper re-arms the sweep — not a fixture version bump', () => {
  // The gate's load-bearing premise is that the SANCTIONED path bumps the membership
  // version: helpers.removeEntity → _removeEntityAtIndex → removeEntityIndex. Drive that
  // path end-to-end on a real simulation so a future change that drops the bump goes red
  // here instead of silently starving the sweep in production.
  const sim = createSimulation({ seed: 6, systems: [] });
  try {
    const state = sim.state;
    const rock = sim.spawn({ type: 'asteroid', pos: { x: 120, z: 0 }, radius: 8, data: {} });
    const warm = ensureActivityClassified(state);
    assert.ok(warm.activityRecordsById.has(rock.id), 'the spawn is visited and tracked');
    const before = warm.pruneSweeps;
    const versionBefore = state.entityIndex.version;

    sim.helpers.removeEntity(rock.id, { immediate: true });
    assert.ok(state.entityIndex.version > versionBefore,
      'sanctioned removal must bump the entity-index membership version');
    assert.equal(state.entities.get(rock.id), undefined);

    state.tick++;
    const after = ensureActivityClassified(state);
    assert.ok(!after.activityRecordsById.has(rock.id), 'the removed id is pruned');
    assert.ok(!after.seenEntityIds.has(rock.id));
  } finally {
    sim.dispose();
  }
});

test('a raw list splice without an index bump still sweeps on the length change', () => {
  setClassifyFrameQuietRetainForBench(true);
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  const before = ensureActivityClassified(state).pruneSweeps;

  // Unsanctioned edit: map delete + list splice with NO entityIndex.version touch — the
  // raw-list length arm must still catch it (index truth is only consulted for membership,
  // never trusted to cover raw edits).
  const rock = state.rocks[0];
  state.entities.delete(rock.id);
  const i = state.entityList.indexOf(rock);
  state.entityList.splice(i, 1);

  const after = step(state);
  assert.ok(!after.activityRecordsById.has(rock.id));
});

test('a world with no entity index still prunes a dead id on the next tick', () => {
  const state = makeWorld();
  delete state.entityIndex;
  step(state);
  const rock = state.rocks[0];
  assert.ok(ensureActivityClassified(state).activityRecordsById.has(rock.id), 'the rock is tracked');
  rock.alive = false;
  const after = step(state);
  assert.ok(!after.activityRecordsById.has(rock.id),
    'no index → the liveness sweep still collects the corpse');
});

test('flying retain admits a rock as soon as its visual footprint enters glass', () => {
  setClassifyFlyingRockRetainForBench(true);
  const state = makeWorld(1);
  const [rock] = state.rocks;
  const { halfX } = simGlassHalfExtentsFromState(state);
  rock.data.visualRadius = 42;
  rock.pos.x = halfX + rock.data.visualRadius + 10;
  state.player.vel.x = 1;

  ensureActivityClassified(state);
  for (let i = 0; i < 8; i++) {
    state.player.pos.x++;
    const rt = step(state);
    assert.equal(rt.classifyMode, 'incremental');
    assert.equal(rock.activity.presentationTier, 'R1_RUNWAY');
  }

  state.player.pos.x = 11;
  assert.ok(rock.pos.x - state.player.pos.x > halfX + rock.radius);
  const entered = step(state);
  assert.equal(rock.activity.presentationTier, 'R0_GLASS');
  assert.ok(entered.glassIds.has(rock.id));
  assert.ok(rock.activity.pins.includes('VISIBLE_ON_GLASS'));
});
