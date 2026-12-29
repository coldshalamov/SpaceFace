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
  queryFarActors,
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

// T4 candidate visits on the tick lane, counted with the suite's existing
// counter: farActorCandidateCount after each tick plus that tick's shelved
// count is the number of candidates the loop visited (no candidate is pruned
// without shelving in these fixtures). Steady state: visits == count before.
test('T4 tick arms A-C: candidate visits over 60 ticks — empty, one relevant, 1,000 unrelated', () => {
  const { state, helpers, bus } = boot();

  // A: empty world pays zero candidate visits per tick.
  for (let t = 0; t < 60; t++) {
    step(state, helpers, bus);
    assert.equal(farActorCandidateCount(state), 0, `empty tick ${t}`);
  }
  assert.equal(farActorCensus(state).farActors, 0);

  // B: one relevant far actor costs exactly one visit, on its shelving tick.
  const ship = spawnFarShip(helpers, 12000);
  const first = step(state, helpers, bus);
  assert.equal(first.shelved, 1);
  assert.equal(farActorCandidateCount(state) + first.shelved, 1, 'one candidate visit on the shelving tick');
  assert.ok(getFarActor(state, ship.id));
  for (let t = 0; t < 59; t++) {
    step(state, helpers, bus);
    assert.equal(farActorCandidateCount(state), 0, `one-actor steady tick ${t}`);
  }
  assert.equal(farActorCensus(state).farActors, 1);

  // C: 1,000 unrelated exact-tier ships are never candidates, so the
  // maintained set stays empty and no per-tick rescan visits them.
  const c = boot();
  for (let i = 0; i < 1000; i++) {
    spawnFarShip(c.helpers, 40 + (i % 50) * 20, SIM_TIER.S1_NEAR);
  }
  for (let t = 0; t < 60; t++) {
    step(c.state, c.helpers, c.bus);
    assert.equal(farActorCandidateCount(c.state), 0, `unrelated tick ${t}`);
  }
  assert.equal(farActorCensus(c.state).farActors, 0);
  assert.equal(c.state.entities.size, 1001, 'unrelated ships stay live and unshelved');
});

test('T4 tick arm D: candidate added after 60 quiet ticks shelves and answers on the very next tick', () => {
  const { state, helpers, bus } = boot();
  for (let t = 0; t < 60; t++) {
    step(state, helpers, bus);
    assert.equal(farActorCandidateCount(state), 0, `quiet tick ${t}`);
  }
  const origin = { x: 12000, z: 0 };
  assert.deepEqual(queryFarActors(state, origin, 200), [], 'nothing to find before it lands');

  const ship = spawnFarShip(helpers, 12000);
  const r = step(state, helpers, bus);
  assert.equal(r.shelved, 1, 'shelves on the very next tick — no rescan delay');
  assert.equal(farActorCandidateCount(state) + r.shelved, 1, 'exactly one candidate visit that tick');
  assert.ok(getFarActor(state, ship.id));
  assert.deepEqual(
    queryFarActors(state, origin, 200).map((rec) => rec.id),
    [ship.id],
    'the next query already includes it',
  );
});

test('T4 measurement pin: eligible candidates are visited every tick until shelved', () => {
  // The candidate loop cannot skip an eligible actor: pilot motion can make
  // any of them shelf-eligible this tick. Pin the current linear cost;
  // a distance-indexed lane would lower these counts deliberately.
  const { state, helpers, bus } = boot();
  for (let i = 0; i < 1000; i++) spawnFarShip(helpers, 12000 + i * 10);
  for (let t = 0; t < 60; t++) {
    const before = farActorCandidateCount(state);
    const r = step(state, helpers, bus);
    const visits = farActorCandidateCount(state) + r.shelved;
    assert.equal(r.shelved, 6, `tick ${t}: shelving cap`);
    assert.equal(visits, 1000 - 6 * t, `tick ${t}: every carried candidate visited`);
    if (t > 0) assert.equal(before, visits, `tick ${t}: steady-state visits equal pre-tick count`);
  }
  assert.equal(farActorCandidateCount(state), 640);
});

test('T4 measurement pin: promotion sweep visits every shelved row every tick', () => {
  // tickFarActors walks table.rows to advance drift and test promotion, so
  // a tick with only far-away rows still touches each row once (pos.x read).
  // Pin the count; de-scanning the sweep would lower it deliberately.
  const { state, helpers, bus } = boot();
  const table = ensureFarActorTable(state);
  const touched = new Set();
  for (let i = 0; i < 40; i++) {
    const id = 3000 + i;
    const cell = { x: 200000 + (i % 10) * 400, z: 200000 + Math.floor(i / 10) * 400 };
    const rec = {
      id, type: 'ship', alive: true, farResident: true,
      pos: { get x() { touched.add(id); return cell.x; }, get z() { return cell.z; } },
      vel: { x: 0, z: 0 }, radius: 8, lastExactT: 0, virtualizedAt: 0, data: {},
    };
    table.rows.push(rec);
    table.byId.set(rec.id, rec);
  }
  table.grid = null;
  ensureFarActorTable(state);
  for (let t = 0; t < 60; t++) {
    touched.clear();
    const r = step(state, helpers, bus);
    assert.equal(r.restored, 0, `tick ${t}: nothing promotes from 200k wu away`);
    assert.equal(touched.size, 40, `tick ${t}: sweep visits == shelved row count`);
    assert.equal(farActorCandidateCount(state), 0);
  }
  assert.equal(farActorCensus(state).farActors, 40, 'rows persist; no budget pass fires');
});

// J4 — quiet-state workload and wake-up on the far lane. One timeline across the
// three suites: idle → insert at tick 31 → clear at 45 → restore at 59. Visits
// use the suite convention above (candidates carried after the tick + shelved
// this tick); the promotion sweep's pos.x reads are counted separately so the
// idle cost of a shelved row stays measured, not hidden.
test('J4 journey: idle→insert@31→clear@45→restore@59 — candidate visits stay authored and wake-ups land on their tick', () => {
  const { state, helpers, bus, player } = boot();
  const emits = [];
  bus.on('world:farActorShelved', (p) => emits.push({ tick: state.tick, type: 'shelved', id: p.id }));
  bus.on('world:farActorRestored', (p) => emits.push({ tick: state.tick, type: 'restored', id: p.id }));

  // Idle ticks 1..30: no candidates, no shelving, no notifications.
  for (let t = 1; t <= 30; t++) {
    const r = step(state, helpers, bus);
    assert.equal(r.shelved + r.restored, 0, `idle tick ${t}`);
    assert.equal(farActorCandidateCount(state) + r.shelved, 0, `idle tick ${t}: zero candidate visits`);
    assert.equal(emits.length, 0, `idle tick ${t}: zero far notifications`);
  }
  assert.equal(farActorCensus(state).farActors, 0);

  // Insert at tick 31: a far dormant ship shelves on that very tick (one visit).
  const ship = spawnFarShip(helpers, 12000);
  const at31 = step(state, helpers, bus);
  assert.equal(state.tick, 31);
  assert.equal(at31.shelved, 1, 'inserted far ship shelves at tick 31 — no dormant-latch delay');
  assert.equal(farActorCandidateCount(state) + at31.shelved, 1, 'exactly one candidate visit at tick 31');
  assert.deepEqual(emits, [{ tick: 31, type: 'shelved', id: ship.id }]);
  assert.deepEqual(queryFarActors(state, { x: 12000, z: 0 }, 200).map((rec) => rec.id), [ship.id],
    'the shelved row answers queries while dormant — discovery is not suppressed');

  // Count the promotion sweep while the row sits shelved and far away.
  const row = getFarActor(state, ship.id);
  let sweepVal = row.pos.x;
  let sweepReads = 0;
  Object.defineProperty(row.pos, 'x', {
    configurable: true,
    get() { sweepReads++; return sweepVal; },
    set(v) { sweepVal = v; },
  });

  // Shelved-idle ticks 32..44: zero candidate visits; the sweep still walks the
  // one shelved row (5 pos.x reads — measured cost, see the T4 pin above).
  for (let t = 32; t <= 44; t++) {
    sweepReads = 0;
    const r = step(state, helpers, bus);
    assert.equal(r.shelved + r.restored, 0, `shelved-idle tick ${t}`);
    assert.equal(farActorCandidateCount(state) + r.shelved, 0, `shelved-idle tick ${t}: zero candidate visits`);
    assert.equal(sweepReads, 5, `shelved-idle tick ${t}: sweep reads for the one shelved row`);
    assert.equal(emits.length, 1, `shelved-idle tick ${t}: no further notifications`);
  }
  Object.defineProperty(row.pos, 'x', { value: sweepVal, writable: true, configurable: true });

  // Clear at tick 45: approaching promotes the row — the shelf clears that tick.
  player.pos.x = 12000;
  player.pos.z = 0;
  const at45 = step(state, helpers, bus);
  assert.equal(state.tick, 45);
  assert.equal(at45.restored, 1, 'approach at tick 45 promotes the shelved row');
  assert.equal(getFarActor(state, ship.id), null, 'the shelf is cleared at tick 45');
  assert.equal(state.entities.has(ship.id), true, 'the actor is live again, not lost');
  assert.deepEqual(emits[1], { tick: 45, type: 'restored', id: ship.id });

  // Idle again ticks 46..58.
  for (let t = 46; t <= 58; t++) {
    const r = step(state, helpers, bus);
    assert.equal(r.shelved + r.restored, 0, `post-clear tick ${t}`);
    assert.equal(farActorCandidateCount(state) + r.shelved, 0, `post-clear tick ${t}: zero candidate visits`);
    assert.equal(emits.length, 2, `post-clear tick ${t}: notifications stay at the two authored transitions`);
  }

  // Restore at tick 59: a far row restored across the save boundary (the
  // insertFarActor reconstruction restoreFarActorTable performs) with the pilot
  // already on it promotes on tick 59 itself — quiet work adds no wake delay.
  const ghost = spawnFarShip(helpers, 5000);
  const rec = insertFarActor(state, ghost, state.simTime || 0, helpers);
  helpers.removeEntity(ghost.id, { immediate: true, reason: 'virtualize' });
  assert.ok(getFarActor(state, rec.id), 'restored row is shelved before the tick');
  player.pos.x = 5000;
  player.pos.z = 0;
  const at59 = step(state, helpers, bus);
  assert.equal(state.tick, 59);
  assert.equal(at59.restored, 1, 'restored row promotes at tick 59');
  assert.equal(at59.shelved, 0);
  assert.equal(getFarActor(state, rec.id), null);
  assert.equal(state.entities.has(ghost.id), true);
  assert.deepEqual(emits[2], { tick: 59, type: 'restored', id: ghost.id });
  assert.equal(emits.length, 3, 'three authored transitions across the whole journey');
});

test('J4 batch sizes: classification batches of 1/3/7 ticks shelve the same actors at the batch boundary', () => {
  // The far lane promises causal identity, not identical tick numbers: skipping
  // classification epochs reseeds candidates, so every batching shelves the same
  // nine ships within two far ticks (shelving cap 6 + carry-forward 3).
  for (const batch of [1, 3, 7]) {
    const { state, helpers, bus } = boot();
    const ids = [];
    for (let i = 0; i < 9; i++) ids.push(spawnFarShip(helpers, 12000 + i * 100).id);
    let farTicks = 0;
    while (farActorCensus(state).farActors < 9 && farTicks < 6) {
      for (let i = 0; i < batch; i++) {
        state.tick = (state.tick | 0) + 1;
        state.simTime = (state.simTime || 0) + 1 / 60;
        ensureActivityClassified(state);
      }
      farTicks++;
      tickFarActors(state, helpers, bus);
    }
    assert.equal(farActorCensus(state).farActors, 9, `batch ${batch}: every ship shelved`);
    assert.ok(farTicks <= 2, `batch ${batch}: shelved within ${farTicks} far tick(s), cap carry-forward only`);
    for (const id of ids) assert.ok(getFarActor(state, id), `batch ${batch}: ship ${id} shelved`);
    assert.equal(farActorCandidateCount(state), 0, `batch ${batch}: no candidate leaks after shelving`);
  }
});
