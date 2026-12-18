// The module-wide empty-quiet latch is gone. Far candidates are maintained per world:
// seeded once in reverse lane order, fed by activity transitions at classification
// boundaries, carried forward while still eligible, and reseeded after a sector
// replacement or a missed epoch. A quiet world pays only for its (empty) candidate
// set — no latch to inherit, and no rescan window before a new far actor shelves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { SIM_TIER, NEAR_EXIT_PAD_WU } from '../src/world/activityClassification.js';
import { ensureActivityClassified } from '../src/world/activityRuntime.js';
import {
  tickFarActors,
  insertFarActor,
  ensureFarActorTable,
  getFarActor,
  farActorCensus,
  farActorCandidateCount,
  farActorTableRadius,
} from '../src/world/farActorTable.js';

function boot(opts = {}) {
  const state = createGameState(opts.seed || 21);
  state.mode = 'flight';
  state.meta.seed = opts.seed || 21;
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  const player = helpers.spawnEntity({
    type: 'ship',
    pos: { x: 0, z: 0 },
    radius: 8,
    mass: 12,
    hull: 100,
    hullMax: 100,
    collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.activity = { simTier: SIM_TIER.S0_EXACT, pinnedExact: true };
  if (state.entityIndex) {
    state.entityIndex.ready = true;
    if (!Number.isFinite(state.entityIndex.version)) state.entityIndex.version = 1;
  }
  return { state, bus, helpers, player };
}

function step(state, helpers, bus) {
  state.tick = (state.tick | 0) + 1;
  state.simTime = (state.simTime || 0) + 1 / 60;
  return tickFarActors(state, helpers, bus);
}

function spawnFarShip(helpers, x, tier = SIM_TIER.S3_DORMANT) {
  const e = helpers.spawnEntity({
    type: 'ship',
    pos: { x, z: 0 },
    radius: 8, mass: 20, hull: 80, hullMax: 80, collides: true,
    data: { trafficRole: 'hauler', homeSectorId: 'sector_ceres_belt' },
  });
  e.activity = { simTier: tier, pinnedExact: false };
  return e;
}

test('no module-wide quiet latch: quiet world holds no candidates and a later far ship shelves next tick', () => {
  const { state, helpers, bus } = boot();
  // Nearby S1 ships only — exact tier, never candidates.
  for (let i = 0; i < 6; i++) {
    const e = helpers.spawnEntity({
      type: 'ship',
      pos: { x: 40 + i * 20, z: 10 },
      radius: 8, mass: 20, hull: 80, hullMax: 80, collides: true,
      data: { trafficRole: 'hauler', homeSectorId: 'sector_ceres_belt' },
    });
    e.activity = { simTier: SIM_TIER.S1_NEAR, pinnedExact: false };
  }
  ensureActivityClassified(state);
  for (let i = 0; i < 3; i++) {
    const r = step(state, helpers, bus);
    assert.equal(r.shelved, 0);
    assert.equal(r.restored, 0);
  }
  assert.equal(tickFarActors._quiet, undefined, 'no module-wide latch state remains');
  assert.equal(state.world.farActorsRuntime, undefined, 'no quiet latch is published');
  assert.equal(farActorCandidateCount(state), 0, 'exact-tier ships are not candidates');

  // A far dormant ship appearing later shelves on the very next tick — there is no
  // 0.5 s rescan window to wait out.
  const ship = spawnFarShip(helpers, 12000);
  const r = step(state, helpers, bus);
  assert.ok(r.shelved >= 1, 'far ship shelves immediately');
  assert.ok(getFarActor(state, ship.id));
});

test('a second world cannot inherit the first world’s candidate state', () => {
  const a = boot();
  const shipA = spawnFarShip(a.helpers, 12000);
  step(a.state, a.helpers, a.bus);
  assert.ok(getFarActor(a.state, shipA.id), 'world A shelved its ship');

  const b = boot();
  assert.equal(tickFarActors._quiet, undefined);
  assert.equal(farActorCandidateCount(b.state), 0, 'world B starts with no candidates');
  assert.equal(farActorCensus(b.state).farActors, 0, 'world B starts with no far rows');
  const shipB = spawnFarShip(b.helpers, 12000);
  const r = step(b.state, b.helpers, b.bus);
  assert.ok(r.shelved >= 1, 'world B shelves its own ship on its first tick');
  assert.ok(getFarActor(b.state, shipB.id));
  assert.equal(farActorCensus(b.state).farActors, 1);
  assert.equal(farActorCensus(a.state).farActors, 1, 'world A’s shelf is untouched');
});

test('shelving cap carries still-eligible actors forward to the next tick', () => {
  const { state, helpers, bus } = boot();
  const ships = [];
  for (let i = 0; i < 9; i++) ships.push(spawnFarShip(helpers, 12000 + i * 100));

  const first = step(state, helpers, bus);
  assert.equal(first.shelved, 6, 'the per-tick shelving cap applies');
  assert.equal(farActorCandidateCount(state), 3, 'the rest carry forward, still eligible');

  const second = step(state, helpers, bus);
  assert.equal(second.shelved, 3, 'carried actors shelf on the next tick');
  assert.equal(farActorCandidateCount(state), 0);
  for (const ship of ships) {
    assert.equal(state.entities.has(ship.id), false, 'every ship left the live table');
    assert.ok(getFarActor(state, ship.id), 'every ship sits on the far shelf');
  }
});

test('player-only motion shelves a carried candidate', () => {
  const { state, helpers, bus, player } = boot();
  state.tick = 1;
  const primed = ensureActivityClassified(state);
  const radii = farActorTableRadius(state);
  const nearExit = (primed.physicsReachWu || 0) + NEAR_EXIT_PAD_WU;
  const x = (nearExit + radii.exit) / 2;
  const ship = spawnFarShip(helpers, x);

  state.tick = 2;
  const inside = tickFarActors(state, helpers, bus);
  assert.equal(inside.shelved, 0, 'inside the far exit radius the ship stays live');
  assert.equal(farActorCandidateCount(state), 1, 'but it is carried as a candidate');

  // Only the pilot moves; the ship never transitions tier again.
  player.pos.x = -1e5;
  state.tick = 3;
  state.simTime = 3 / 60;
  const left = tickFarActors(state, helpers, bus);
  assert.ok(left.shelved >= 1, 'departure shelves the carried candidate');
  assert.ok(getFarActor(state, ship.id));
});

test('far rows present: catch-up and promotion stay live on approach', () => {
  const { state, helpers, bus, player } = boot();
  const ghost = spawnFarShip(helpers, 8000);
  ensureFarActorTable(state);
  const rec = insertFarActor(state, ghost, state.simTime || 0);
  helpers.removeEntity(ghost.id, { immediate: true, reason: 'virtualize' });
  assert.ok(getFarActor(state, rec.id));

  step(state, helpers, bus);
  assert.equal(tickFarActors._quiet, undefined, 'rows present never arm a latch');
  assert.ok(getFarActor(state, rec.id), 'the row stays shelved while the pilot is far');

  player.pos.x = 8000;
  player.pos.z = 0;
  const result = step(state, helpers, bus);
  assert.ok(result.restored >= 1, `expected restore, got ${JSON.stringify(result)}`);
  assert.equal(getFarActor(state, rec.id), null);
});

test('missed epoch reseeds: a ship spawned while far ticks were skipped still shelves', () => {
  const { state, helpers, bus } = boot();
  step(state, helpers, bus);
  const ship = spawnFarShip(helpers, 12000);

  // Classification runs (and clears its boundary lists) for three ticks with no far tick.
  for (let i = 0; i < 3; i++) {
    state.tick = (state.tick | 0) + 1;
    state.simTime = (state.simTime || 0) + 1 / 60;
    ensureActivityClassified(state);
  }
  assert.equal(farActorCandidateCount(state), 0, 'the boundary was missed, not absorbed');
  assert.equal(state.entities.has(ship.id), true, 'the ship is live and unshelved');

  const r = step(state, helpers, bus);
  assert.ok(r.shelved >= 1, 'reseed after the missed epoch shelves it');
  assert.ok(getFarActor(state, ship.id));
});

test('sector replacement reseeds and prunes retired candidates', () => {
  const { state, helpers, bus } = boot();
  state.world.currentSectorId = 'sector_a';
  const primed = ensureActivityClassified(state);
  const radii = farActorTableRadius(state);
  const nearExit = (primed.physicsReachWu || 0) + NEAR_EXIT_PAD_WU;
  const carried = spawnFarShip(helpers, (nearExit + radii.exit) / 2);
  step(state, helpers, bus);
  assert.equal(farActorCandidateCount(state), 1, 'sector A candidate is carried');

  // Sector replacement: new traffic arrives (spawned first so its id cannot be the
  // retired actor's recycled slot), the old actor retires, the sector id changes.
  const fresh = spawnFarShip(helpers, 12000);
  helpers.removeEntity(carried.id, { immediate: true });
  state.world.currentSectorId = 'sector_b';
  const r = step(state, helpers, bus);
  assert.ok(r.shelved >= 1, 'the new sector’s far ship shelves after reseed');
  assert.ok(getFarActor(state, fresh.id));
  assert.equal(getFarActor(state, carried.id), null, 'the retired candidate never shelves');
  assert.equal(farActorCandidateCount(state), 0, 'no stale candidate survives the reseed');
});
