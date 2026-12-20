import assert from 'node:assert/strict';
import test from 'node:test';
import { createContinueAdmissionGate } from '../src/runtime/laneSimulationService.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketReader, createCombatDrawPacketWriter } from '../src/runtime/combatDrawPacket.js';
import { createRequiredCombatOutcomeConsumer } from '../src/runtime/requiredCombatOutcomes.js';
// LIFE-35B staged candidate session owner (pipelineReadiness) over the
// REAL load session machinery — the publish stamp bindRun performs.
import { createPrivateSessionOwner } from '../src/render/pipelineReadiness.js';
import { createLoadSession, getLoadSession } from '../src/core/loadSession.js';

function restoredState() {
  return {
    mode: 'loading',
    tick: 120,
    playerId: 1,
    entities: new Map([[1, { id: 1, occupantGeneration: 7 }]]),
    world: { currentSectorId: 'sector_helios_prime', enterSerial: 3 },
  };
}

const committed = { slot: '1', restoredMotion: { tick: 120 } };
const staged = (_state, identity) => ({ ...identity, epoch: 2, packetSequence: 1 });

test('Continue without save:restoring binds the next restore and waits for the exact flight picture', () => {
  const gate = createContinueAdmissionGate();
  const state = restoredState();
  let picture;
  assert.equal(gate.begin(5, 'latest', 1), true);
  assert.equal(gate.held, true);
  assert.equal(gate.receiptAdmission('save:loaded', committed, 1), null);
  gate.commit(state, committed, 1, () => assert.fail('old restore receipt'));
  gate.commit(state, committed, 2, (current, identity) => {
    assert.equal(current, state);
    picture = staged(current, identity);
    return picture;
  });
  assert.equal(gate.receiptAdmission('save:loaded', { slot: '1' }, 2), 5);
  assert.equal(gate.receiptAdmission('save:error', { slot: '1', reason: 'load_failed' }, 2), null);
  assert.equal(picture.tick, 120);
  assert.equal(gate.disposition(picture, state, 5), 'awaiting-flight-mode');
  assert.equal(gate.open(picture, state, 5), false);
  state.mode = 'flight';
  assert.equal(gate.disposition({ ...picture, packetSequence: 2 }, state, 5), 'picture-token-mismatch');
  assert.equal(gate.open({ ...picture, packetSequence: 2 }, state, 5), false);
  assert.equal(gate.open(picture, state, 6), false);
  assert.equal(gate.disposition(picture, state, 6), 'stale-admission');
  assert.equal(gate.disposition(picture, { ...state, world: { ...state.world } }, 5), 'restored-world-changed');
  assert.equal(gate.open(picture, { ...state, world: { ...state.world } }, 5), false);
  assert.equal(gate.open(picture, state, 5), true);
  assert.equal(gate.held, false);
  assert.equal(gate.open(picture, state, 5), false);
  assert.equal(gate.disposition(picture, state, 5), 'no-pending-admission');
  assert.equal(gate.begin(5, 'latest'), false);
});

test('a held shared restore names the exact roster even before the new journal rebuild', () => {
  const gate = createContinueAdmissionGate();
  const state = restoredState();
  const player = state.entities.get(state.playerId);
  player.pos = { x: 143, y: 0, z: -120 };
  state.entities.delete(state.playerId);
  state.entities.set(2, { id: 2, occupantGeneration: 4, pos: { x: 8, y: 0, z: 2 } });
  state.entities.set(state.playerId, player);
  const table = createRenderTable({ capacity: 1 });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const journal = { activePoseEntities: () => [], getActiveGeneration: () => 0, getWriteSequence: () => 211 };
  assert.ok(gate.begin(11, 'latest', 1));
  let receipt;
  gate.commit(state, committed, 2, (current, identity) => {
    receipt = staged(current, identity);
    writer.writeTick(current, current.tick, 2, 50, journal, null, receipt);
    return receipt;
  });
  const slot = reader.read(51).snapshot;
  assert.equal(slot.journalEnd, 0);
  assert.equal(slot.overflow, true);
  assert.ok(reader.matchesRestore(slot, receipt));
  assert.equal(reader.matchesRestore(slot, { ...receipt, playerGeneration: 8 }), false);
  state.mode = 'flight';
  assert.equal(gate.open({ ...receipt, tablePublish: 0 }, state, 11), false);
  const next = { ...receipt };
  writer.writeTick(state, state.tick, 2, 51, journal, null, next);
  assert.equal(reader.matchesRestore(reader.read(52).snapshot, receipt), false, 'a same-tick republish is a different picture');
  assert.equal(gate.open(receipt, state, 11), true);
});

test('Continue does not reuse an uncommitted or aborted saved picture', () => {
  const gate = createContinueAdmissionGate();
  const state = restoredState();
  assert.equal(gate.begin(10, '1'), true);
  assert.equal(gate.begin(11, '1'), false, 'the same save owner cannot overlap decoding');
  assert.equal(gate.receiptAdmission('save:error', { slot: '1', reason: 'read_failed' }, 0), 10);
  assert.equal(gate.held, true, 'rejection requires a safe route handoff');
  gate.commit(state, committed, 1, () => assert.fail('failed restore cannot stage'));
  gate.abort();
  assert.equal(gate.held, false);
  assert.equal(gate.begin(11, '1'), true);
});

test('Continue ignores concurrent write and export faults even when the resolved slot matches', () => {
  const gate = createContinueAdmissionGate();
  const state = restoredState();
  assert.equal(gate.begin(12, 'latest', 1), true);
  for (const payload of [
    { slot: '1', reason: 'readback_failed', ok: false, autosave: false },
    { slot: '1', reason: 'superseded' },
    { slot: '1', reason: 'export_failed' },
    { slot: 'settings', reason: 'settings_write_failed' },
    { slot: 'import', reason: 'read_failed' },
  ]) {
    assert.equal(gate.receiptAdmission('save:error', payload, 2), null);
  }
  let picture;
  gate.commit(state, committed, 2, (current, identity) => (picture = staged(current, identity)));
  assert.equal(picture?.admission, 12);
});

test('staged restore draw is readable at the saved tick and grants no live outcome coverage', () => {
  const writer = createCombatDrawPacketWriter(null);
  const reader = createCombatDrawPacketReader();
  assert.equal(writer.write({
    epoch: 2, schema: COMBAT_DRAW_PACKET_SCHEMA, admissionGeneration: 5, contentVersion: 1,
    scope: 2, coverageTick: 120, gameplayCommit: 0, physicsCommit: 0, simTime: 2,
    timeOrigin: 0, monotonicMs: 1, resolvedInputSequence: 0, outcomeSequence: 0, playerId: 1,
  }, () => ({ rowCount: 0 })), 1);
  const credit = reader.acceptTransfer(writer.takeTransfer());
  assert.equal(writer.returnCredit(credit), true);
  const packet = reader.read();
  assert.equal(packet.coverageTick, 120);
  assert.equal(packet.gameplayCommit, 0);
  assert.equal(packet.physicsCommit, 0);
  const outcomes = createRequiredCombatOutcomeConsumer({ dispatch: () => assert.fail('staging has no live outcome') });
  assert.equal(outcomes.cover(packet), false);
});

test('LIFE-35B: the candidate session owner carries the publish stamp and resolves its session', () => {
  const owner = createPrivateSessionOwner();
  assert.equal(owner._loadSession, null, 'owner starts empty (no pre-commit session)');
  const liveState = { render: {} };
  const session = createLoadSession({ generation: 9 });
  session.installPrepared(owner, liveState);
  assert.equal(owner._loadSession, session, 'publish stamp lands on the candidate owner');
  assert.equal(getLoadSession(owner), session, 'owner resolves its stamped session');
  assert.equal(liveState.render.loadSession, session, 'live render owner stamped alongside');
});

test('LIFE-35B: readiness keys are the production {generation, arrival, contextEpoch} triple', () => {
  // The exact check bindRun.ready() performs (preparedForRun with the
  // roster sector as arrival and state.contextRestoreSeq as contextEpoch).
  const session = createLoadSession({ generation: 9 });
  const key = { generation: 9, arrival: 'sector_b', contextEpoch: 2 };
  const requirement = session.beginRequirement({ ...key, units: [{ id: 'sector' }] });
  assert.equal(session.preparedForRun(key.generation, key.arrival, key.contextEpoch), false,
    'unprepared until units complete');
  requirement.freeze();
  requirement.completeUnit('sector', key);
  requirement.markAttached(key);
  requirement.noteGpuReceipt(key);
  assert.equal(session.preparedForRun(key.generation, key.arrival, key.contextEpoch), true,
    'prepared under the production key');
  assert.equal(session.preparedForRun(9, 'sector_other', 2), false,
    'a different arrival key never reads prepared');
  assert.equal(session.preparedForRun(10, 'sector_b', 2), false,
    'a different generation key never reads prepared');
  assert.equal(session.preparedForRun(9, 'sector_b', 3), false,
    'a different context epoch never reads prepared');
});
