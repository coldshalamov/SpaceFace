import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { isSystemScopeReady, restoreSystemActivity } from '../src/core/worldActivityManager.js';
import { fieldDepletion, fieldMemoryReadout, recordFieldExtraction,
  openRichSeamOpportunity, reserveRichSeamOpportunity, missReservedRichSeamOpportunity,
  migrateFieldActivityClock } from '../src/systems/fieldDepletion.js';
import { world } from '../src/systems/world.js';
import { ships, makeShipEntitySpec } from '../src/systems/ships.js';
import { cargo } from '../src/systems/cargo.js';
import { save } from '../src/save/saveSystem.js';

const N = 3600;
const DT = 1 / 60;
const HOME = 'sector_helios_prime';
const REMOTE = 'sector_pallas_drift';

function populate(state) {
  for (const [fieldId, count] of [['field_dense', 5], ['field_worked', 3]]) {
    for (let i = 0; i < count; i++) {
      recordFieldExtraction(state, { fieldId, sectorId: REMOTE, extractedU: 32, tick: 0 });
    }
  }
}

function fixture() {
  const state = createGameState(47);
  state.mode = 'flight';
  state.runtime = { profileId: 'production' };
  state.world.currentSectorId = HOME;
  const bus = createBus();
  const owner = Object.create(fieldDepletion);
  owner.init({ state, bus });
  populate(state);
  const events = [];
  bus.on('field:richSeamMissed', payload => events.push({ tick: state.tick, payload: structuredClone(payload) }));
  return { state, owner, bus, events };
}

function step(f, tick, { awake = false, dt = DT } = {}) {
  f.state.tick = tick;
  f.state.simTime = tick * DT;
  if (awake) fieldMemoryReadout(f.state, 'field_dense');
  f.owner.update(dt, f.state);
}

function wake(f) {
  f.state.world.currentSectorId = REMOTE;
  step(f, N + 1);
  assert.equal(isSystemScopeReady(f.state, 'fieldDepletion', { sectorId: REMOTE }), true);
}

function snapshot(f) {
  return JSON.parse(JSON.stringify(f.owner.serialize()));
}

function reload(f) {
  const saved = JSON.parse(JSON.stringify({ tick: f.state.tick, simTime: f.state.simTime,
    currentSectorId: f.state.world.currentSectorId, activity: f.state.world.systemActivity,
    fields: f.owner.serialize() }));
  f.owner.destroy();
  const loaded = fixture();
  loaded.state.tick = saved.tick;
  loaded.state.simTime = saved.simTime;
  loaded.state.world.currentSectorId = saved.currentSectorId;
  restoreSystemActivity(loaded.state, saved.activity);
  loaded.owner.deserialize(saved.fields);
  return loaded;
}

for (const cadence of [1, 30]) {
  test(`fieldDepletion: exact nonempty 3600-tick dormancy at cadence ${cadence}`, () => {
    const awake = fixture();
    const dormant = fixture();
    for (let tick = 1; tick <= N; tick++) {
      if (tick % cadence) continue;
      step(awake, tick, { awake: true, dt: cadence * DT });
      step(dormant, tick, { dt: cadence * DT });
    }
    assert.equal(dormant.state.fieldDepletion.fields.field_dense.depletion, 0.4,
      'a dormant positive field receives no historical recovery visits');
    assert.ok(awake.state.fieldDepletion.fields.field_dense.depletion < 0.4);
    for (const f of [awake, dormant]) wake(f);
    assert.deepEqual(snapshot(dormant), snapshot(awake));
    assert.equal(dormant.state.world.systemActivity.budgets.fieldDepletion, undefined,
      'the closed form spends no catch-up record budget');
  });
}

test('fieldDepletion: dormant JSON save resumes the exact recovery phase', () => {
  const awake = fixture();
  let dormant = fixture();
  for (let tick = 1; tick <= N; tick++) {
    step(awake, tick, { awake: true });
    step(dormant, tick);
    if (tick === 1700) dormant = reload(dormant);
  }
  for (const f of [awake, dormant]) wake(f);
  assert.deepEqual(snapshot(dormant), snapshot(awake));
});

test('fieldDepletion: zero crossing and rich-seam expiry retain their exact original ticks', () => {
  const awake = fixture();
  const dormant = fixture();
  for (const f of [awake, dormant]) {
    recordFieldExtraction(f.state, { fieldId: 'field_almost_healed', sectorId: REMOTE, extractedU: 1 });
    openRichSeamOpportunity(f.state, { fieldId: 'field_dense', activityObjectSlotId: 'slot_remote',
      sectorId: REMOTE, sourceCycle: 1, durationS: 17.25 });
  }
  for (let tick = 1; tick <= N; tick++) {
    step(awake, tick, { awake: true });
    step(dormant, tick);
    if (tick === 602) {
      assert.equal(dormant.state.fieldDepletion.fields.field_almost_healed.depletion, 0);
      assert.equal(dormant.state.fieldDepletion.fields.field_almost_healed.lastChangedT, 10.033333);
    }
  }
  assert.deepEqual(dormant.events, awake.events);
  assert.equal(dormant.events[0].tick, 1035);
  for (const f of [awake, dormant]) wake(f);
  assert.deepEqual(snapshot(dormant), snapshot(awake));
});

test('fieldDepletion: targeted extraction before a recovery boundary retains same-tick ordering', () => {
  const awake = fixture();
  const dormant = fixture();
  for (let tick = 1; tick <= N; tick++) {
    for (const f of [awake, dormant]) {
      f.state.tick = tick;
      f.state.simTime = tick * DT;
      if (tick === 1806) {
        f.bus.emit('mining:npcExtraction', { fieldId: 'field_dense', sectorId: REMOTE,
          extractedU: 4, minerId: 81, jobId: 'job:remote' });
      }
    }
    step(awake, tick, { awake: true });
    step(dormant, tick);
  }
  for (const f of [awake, dormant]) wake(f);
  assert.deepEqual(snapshot(dormant), snapshot(awake));
  assert.equal(dormant.state.fieldDepletion.receipts.at(-1).tick, 1806);
});

test('fieldDepletion: recovery listeners read committed scope state synchronously', () => {
  const f = fixture();
  for (let tick = 1; tick <= 300; tick++) step(f, tick);
  const reads = [];
  f.bus.on('fieldDepletion:changed', payload => {
    if (payload.reason !== 'recovery') return;
    assert.equal(isSystemScopeReady(f.state, 'fieldDepletion', { sectorId: REMOTE }), true);
    reads.push(fieldMemoryReadout(f.state, payload.fieldId));
  });
  f.state.world.currentSectorId = REMOTE;
  step(f, 301);
  assert.equal(reads.length, 2);
  assert.equal(reads[0].depletion, 0.398142);
  assert.equal(reads[1].depletion, 0.238142);
});

test('fieldDepletion: a targeted reservation loss prepares its dormant sector first', () => {
  const f = fixture();
  const identity = { fieldId: 'field_dense', activityObjectSlotId: 'slot_remote', sectorId: REMOTE };
  openRichSeamOpportunity(f.state, { ...identity, sourceCycle: 1 });
  const reservation = { ...identity, reservedByKind: 'npc', reservedById: 99,
    reservedByStableId: 'miner:stable', reservedByWorldRecordId: 'wr:miner',
    reservedByActivityActorSlotId: 'slot:miner', reservedByJobId: 'job:miner' };
  assert.ok(reserveRichSeamOpportunity(f.state, reservation));
  for (let tick = 1; tick <= 350; tick++) step(f, tick);
  assert.equal(f.state.fieldDepletion.fields.field_dense.depletion, 0.4);
  assert.equal(missReservedRichSeamOpportunity(f.state, reservation).state, 'missed');
  assert.equal(f.state.fieldDepletion.fields.field_dense.depletion, 0.398142);
  assert.equal(isSystemScopeReady(f.state, 'fieldDepletion', { sectorId: REMOTE }), true);
});

test('fieldDepletion: a saved prepared read returns to dormancy after its ordinary grant', () => {
  let dormant = fixture();
  const awake = fixture();
  for (let tick = 1; tick <= 350; tick++) {
    step(awake, tick, { awake: true });
    step(dormant, tick);
    if (tick === 200) {
      fieldMemoryReadout(dormant.state, 'field_dense');
      dormant = reload(dormant);
    }
    if (tick === 202) {
      assert.equal(isSystemScopeReady(dormant.state, 'fieldDepletion', { sectorId: REMOTE }), false);
    }
  }
  assert.equal(dormant.state.fieldDepletion.fields.field_dense.depletion, 0.4);
  fieldMemoryReadout(dormant.state, 'field_dense');
  assert.deepEqual(snapshot(dormant), snapshot(awake));
});

test('fieldDepletion: an owned clock can recover when a legacy world omits optional scope stamps', () => {
  const awake = fixture();
  const dormant = fixture();
  for (let tick = 1; tick <= 500; tick++) {
    step(awake, tick, { awake: true });
    step(dormant, tick);
  }
  delete dormant.state.world.systemActivity;
  assert.equal(fieldMemoryReadout(dormant.state, 'field_dense').depletion, 0.398142);
  assert.deepEqual(snapshot(dormant), snapshot(awake));
});

test('fieldDepletion: old saves remain absent-in absent-out and invalid activity clocks reject', () => {
  const f = fixture();
  const old = snapshot(f);
  assert.equal(old.activityClock, undefined);
  f.owner.deserialize(old);
  assert.equal(snapshot(f).activityClock, undefined);
  assert.equal(migrateFieldActivityClock(undefined), null);
  for (const input of [{ schemaVersion: 2 }, { schemaVersion: 1, units: 10,
    accumulator: 1, lastRecoveryT: 5, fieldUnits: { field_dense: 11 } }]) {
    assert.throws(() => f.owner.deserialize({ ...old, activityClock: input }), /Invalid field activity/);
    assert.deepEqual(snapshot(f), old, 'validation precedes mutation');
  }
});

function realSaveFixture(t) {
  const sim = createSimulation({ seed: 47, systems: [ships, cargo, world, fieldDepletion, save], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.runtime = { profileId: 'production' };
  state.onboarding = { active: false, finished: true };
  state.meta.createdAt = '2026-11-04T00:00:00.000Z';
  sim.registry.get('ships').newGame();
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true,
    player: state.player, fittings: state.player.ownedShips[0].fittings }));
  state.playerId = player.id;
  sim.registry.get('world').enterSector(HOME);
  populate(state);
  return { sim, state, bus, owner: sim.registry.get('fieldDepletion'), saver: sim.registry.get('save') };
}

for (const cold of [false, true]) {
  test(`fieldDepletion: real ${cold ? 'cold' : 'same-instance'} loadEnvelope preserves dormant recovery`, t => {
    const awake = realSaveFixture(t);
    let dormant = realSaveFixture(t);
    for (let tick = 1; tick <= N; tick++) {
      step(awake, tick, { awake: true });
      step(dormant, tick);
      if (tick === 1700) {
        const envelope = JSON.parse(JSON.stringify(dormant.saver.serialize('field-dormancy')));
        assert.ok(envelope.data.fieldDepletion.activityClock);
        assert.equal(envelope.data.fieldDepletion.fields.field_dense.depletion, 0.4);
        if (cold) dormant = realSaveFixture(t);
        assert.equal(dormant.saver.loadEnvelope(envelope, 'field-dormancy'), true);
        dormant.state.mode = 'flight';
      }
    }
    for (const f of [awake, dormant]) wake(f);
    assert.deepEqual(snapshot(dormant), snapshot(awake));
  });
}
