import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { ambushSignatures } from '../src/systems/ambushSignatures.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { isSystemScopeReady, prepareSystemScope, restoreSystemActivity } from '../src/core/worldActivityManager.js';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { ships, makeShipEntitySpec } from '../src/systems/ships.js';
import { cargo } from '../src/systems/cargo.js';
import { save } from '../src/save/saveSystem.js';
import { fnv1a } from '../src/save/checksum.js';

const N = 3600;
const DT = 1 / 60;
const HOME = 'sector_helios_prime';
const REMOTE = 'sector_pallas_drift';

function plan(id) {
  return { encounterId: id, shapeId: 'towed_lure', sectorId: REMOTE,
    zoneId: 'zone_pallas_ambush', zoneName: 'Sker-Run Ambush',
    zoneCenter: { x: 0, z: 0 }, zoneRadius: 420, dueAt: 1e9 };
}

function fixture(seed) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.world.currentSectorId = REMOTE;
  state.encounterDirector = { pending: [plan('departed'), plan('retained')] };
  const bus = createBus();
  const owner = Object.create(ambushSignatures);
  owner.init({ state, bus });
  const director = Object.assign(Object.create(encounterDirector), { state, bus });
  const events = [];
  bus.on('ambushSignature:scanned', (payload) => events.push(structuredClone(payload)));
  owner.update(DT, state);
  assert.equal(Object.keys(state.ambushSignatures.tells).length, 2);
  return { state, owner, director, bus, events, seed };
}

function reload(f) {
  const saved = JSON.parse(JSON.stringify({ tick: f.state.tick, simTime: f.state.simTime,
    currentSectorId: f.state.world.currentSectorId, activity: f.state.world.systemActivity,
    signatures: f.owner.serialize(), pending: f.director.serializeDormantPending() }));
  f.owner.destroy();
  const restored = fixture(f.seed);
  restored.state.tick = saved.tick;
  restored.state.simTime = saved.simTime;
  restored.state.world.currentSectorId = saved.currentSectorId;
  restored.state.encounterDirector.pending = [];
  restoreSystemActivity(restored.state, saved.activity);
  restored.director.restoreDormantPending(saved.pending);
  restored.owner.deserialize(saved.signatures);
  return restored;
}

function run(seed, { cadence = 1, mutations = false, saveAt = null } = {}) {
  const awake = fixture(seed);
  let dormant = fixture(seed);
  dormant.state.world.currentSectorId = HOME;
  for (let tick = 1; tick <= N; tick++) {
    for (const { state, owner, director } of [awake, dormant]) {
      state.tick = tick;
      state.simTime += DT;
      // Exercise the director's same-tick push/splice notification protocol at
      // non-cadence boundaries; there is no intervening signature update.
      if (mutations && tick === 1211) {
        state.encounterDirector.pending.push(plan('transient'), plan('new-retained'));
        director._notifyPendingChanged();
      }
      if (mutations && tick === 2397) {
        state.encounterDirector.pending.splice(0, 1);
        const index = state.encounterDirector.pending.findIndex((item) => item.encounterId === 'transient');
        state.encounterDirector.pending.splice(index, 1);
        director._notifyPendingChanged();
      }
      if (tick % cadence === 0) {
        owner.update(DT, state);
      }
    }
    if (tick === saveAt) dormant = reload(dormant);
  }
  assert.equal(isSystemScopeReady(dormant.state, 'ambushSignatures', { sectorId: REMOTE }), false);
  dormant.state.world.currentSectorId = REMOTE;
  for (const f of [awake, dormant]) {
    const { state, bus } = f;
    state.tick = N + 1;
    state.simTime += DT;
    const pos = state.ambushSignatures.tells['ambushTell:retained'].pos;
    bus.emit('scan:pulse', { pos });
  }
  assert.equal(isSystemScopeReady(dormant.state, 'ambushSignatures', { sectorId: REMOTE }), true);
  assert.deepEqual(dormant.state.ambushSignatures, awake.state.ambushSignatures,
    'the synchronous scan sees the exact previous scheduled owner boundary');
  assert.deepEqual(dormant.events, awake.events, 'the same pulse resolves the same labels in the same order');
  for (let tick = N + 1; tick <= N + cadence; tick++) {
    for (const { state, owner } of [awake, dormant]) {
      state.tick = tick;
      if (tick > N + 1) state.simTime += DT;
      if (tick % cadence === 0) owner.update(DT, state);
    }
  }
  assert.deepEqual(dormant.state.ambushSignatures, awake.state.ambushSignatures);
  assert.equal(dormant.state.world.systemActivity.budgets.ambushSignatures, undefined,
    'zero-median closed form never enters replay or spends a catch-up unit');
  return { awake: awake.state.ambushSignatures, dormant: dormant.state.ambushSignatures };
}

for (const cadence of [1, 30]) {
  test(`ambush tells are exact after 3600 dormant ticks at owner cadence ${cadence}`, () => {
    run(9021, { cadence });
  });
  test(`pending-plan mutation wakes preserve created and terminal observations at cadence ${cadence}`, () => {
    run(4242, { cadence, mutations: true });
  });
  test(`a dormant JSON save preserves exact ambush state at cadence ${cadence}`, () => {
    const neverSaved = run(4242, { cadence, mutations: true });
    const saved = run(4242, { cadence, mutations: true, saveAt: 1700 });
    assert.deepEqual(saved.dormant, neverSaved.dormant);
  });
}

test('dormant-plan validation is pure and leaves current-sector planning untouched', () => {
  const f = fixture(9021);
  const original = structuredClone(f.state.encounterDirector.pending);
  f.director.restoreDormantPending(undefined);
  assert.deepEqual(f.state.encounterDirector.pending, original);
  for (const saved of [{ schemaVersion: 2, rows: [] }, { schemaVersion: 1, rows: [{}] }]) {
    assert.throws(() => f.director.validateDormantPending(saved), /Invalid dormant encounter/);
    assert.deepEqual(f.state.encounterDirector.pending, original);
  }
  f.director.restoreDormantPending({ schemaVersion: 1, rows: [plan('current-sector-intruder')] });
  assert.deepEqual(f.state.encounterDirector.pending, original);
});

function realSaveFixture(t) {
  const sim = createSimulation({ seed: 4242,
    systems: [ships, cargo, world, encounterDirector, ambushSignatures, save], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.onboarding = { active: false, finished: true };
  state.meta.createdAt = '2026-11-04T00:00:00.000Z';
  sim.registry.get('ships').newGame();
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true,
    player: state.player, fittings: state.player.ownedShips[0].fittings }));
  state.playerId = player.id;
  sim.registry.get('world').enterSector(HOME);
  const director = sim.registry.get('encounterDirector');
  state.encounterDirector.pending.push(plan('remote-envelope'));
  director._notifyPendingChanged();
  const owner = sim.registry.get('ambushSignatures');
  owner.update(DT, state);
  return { sim, state, bus, director, owner, saver: sim.registry.get('save') };
}

function advanceReal(f, start, end, alwaysAwake = false) {
  for (let tick = start; tick <= end; tick++) {
    f.state.tick = tick;
    f.state.simTime += DT;
    if (tick % 30 !== 0) continue;
    if (alwaysAwake) {
      prepareSystemScope(f.state, 'ambushSignatures', { sectorId: REMOTE, reconstruct() {} });
    }
    f.owner.update(DT, f.state);
  }
}

for (const cold of [false, true]) test(`real ${cold ? 'cold' : 'same-instance'} loadEnvelope resumes sleeping ambush state through 3600 ticks`, (t) => {
  const awake = realSaveFixture(t);
  let dormant = realSaveFixture(t);
  advanceReal(awake, 1, N, true);
  advanceReal(dormant, 1, 1700);
  const savedScopes = structuredClone(dormant.state.world.systemActivity);
  const envelope = JSON.parse(JSON.stringify(dormant.saver.serialize('ambush-dormancy')));
  assert.ok(envelope.data.ambushSignatures);
  assert.ok(envelope.data.encounterDirector.dormantPending.rows.some((row) => row.encounterId === 'remote-envelope'));
  if (cold) dormant = realSaveFixture(t);
  assert.equal(dormant.saver.loadEnvelope(envelope, 'ambush-dormancy'), true);
  assert.deepEqual(dormant.state.world.systemActivity, savedScopes,
    'world re-entry cannot erase incoming sleeping scope stamps');
  assert.equal(dormant.state.encounterDirector.pending.filter((row) => row.encounterId === 'remote-envelope').length, 1);
  dormant.state.mode = 'flight';
  advanceReal(dormant, 1701, N);
  for (const f of [awake, dormant]) {
    f.state.tick++;
    f.state.simTime += DT;
    f.state.world.currentSectorId = REMOTE;
    f.owner.update(DT, f.state);
  }
  assert.deepEqual(dormant.state.ambushSignatures, awake.state.ambushSignatures);
  assert.equal(dormant.state.world.systemActivity.budgets.ambushSignatures, undefined);
});

test('real restore rejects malformed or future dormant sources before save:loaded', (t) => {
  const f = realSaveFixture(t);
  advanceReal(f, 1, 90);
  const original = structuredClone(f.state.ambushSignatures);
  const baseline = JSON.parse(JSON.stringify(f.saver.serialize('ambush-invalid')));
  let loaded = 0;
  f.bus.on('save:loaded', () => { if (!f.saver._rollbackInProgress) loaded++; });
  for (const bad of [{ schemaVersion: 2, rows: [] }, { schemaVersion: 1, rows: [{}] }]) {
    const envelope = structuredClone(baseline);
    envelope.data.encounterDirector.dormantPending = bad;
    envelope.checksum = fnv1a(JSON.stringify(envelope.data));
    assert.equal(f.saver.loadEnvelope(envelope, 'ambush-invalid'), false);
    assert.equal(loaded, 0);
    assert.deepEqual(f.state.ambushSignatures, original);
  }
});

test('a legacy envelope without dormancy subtrees keeps ordinary current-sector replanning', (t) => {
  const f = realSaveFixture(t);
  advanceReal(f, 1, 90);
  const envelope = JSON.parse(JSON.stringify(f.saver.serialize('ambush-legacy')));
  delete envelope.data.ambushSignatures;
  delete envelope.data.encounterDirector.dormantPending;
  delete envelope.data.world.systemActivity;
  envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  assert.equal(f.saver.loadEnvelope(envelope, 'ambush-legacy'), true);
  assert.deepEqual(f.state.ambushSignatures, { schemaVersion: 1, tells: {}, lastScan: null });
  assert.equal(f.state.world.systemActivity, undefined);
  assert.ok(f.state.encounterDirector.pending.length > 0);
  assert.ok(f.state.encounterDirector.pending.every((item) => item.sectorId === HOME));
  assert.equal(f.state.encounterDirector.plannedKey, `${HOME}#0`);
});
