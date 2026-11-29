import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMBAT_DRAW_PACKET_SCHEMA, COMBAT_DRAW_ROW as ROW,
  createCombatDrawPacketReader, createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import { createCombatLineAcquisitionView, createCombatLineAcquisitionWriter } from '../src/runtime/combatLineFrames.js';

const layout = { capacity: 1, attachmentCapacity: 0, cueCapacity: 0 };

const candidate = (targetId, occupantGeneration, targetLabel) => ({
  targetId, occupantGeneration, targetType: 'asteroid', targetLabel,
  context: 'precision-pick', hostileContext: false, intentLabel: 'PICK',
  confidence: 0.82, score: 0.9, rating: 'clear', status: 'ready', reason: null,
  reasons: { context: 'pick', range: 0.9 },
});

const published = () => ({
  schemaVersion: 1, id: 'massline-acquisition:17', publishedTick: 81, publishedAt: 1.35, validUntil: 1.63,
  selected: candidate(45, 806, 'Éclat — Anchor'),
  alternatives: [candidate(47, 810, 'Silicate')],
  intent: { turn: 0.25, moveX: 0, moveZ: -0.7, source: 'cursor', hostileContext: false },
  reason: null,
});

function fixture(shared) {
  const state = {
    playerId: 2, tick: 81, simTime: 1.35,
    entities: new Map([[2, { id: 2, occupantGeneration: 500 }], [45, { id: 45, occupantGeneration: 806 }]]),
    masslineAcquisition: published(),
  };
  const descriptor = shared ? createSharedCombatDrawPacket(layout.capacity, layout) : null;
  const writer = createCombatDrawPacketWriter(descriptor, layout);
  const reader = createCombatDrawPacketReader();
  if (descriptor) assert.equal(reader.bindShared(descriptor), true);
  const fillAcquisition = createCombatLineAcquisitionWriter();
  const publish = (override) => {
    const sequence = writer.write({
      epoch: 1, schema: COMBAT_DRAW_PACKET_SCHEMA, contentVersion: 1, scope: 2,
      coverageTick: state.tick, gameplayCommit: state.tick, physicsCommit: state.tick,
      simTime: state.simTime, timeOrigin: 1, monotonicMs: 1,
      resolvedInputSequence: 0, outcomeSequence: 0, playerId: state.playerId, admissionGeneration: 9,
    }, (columns) => {
      const { rows } = columns;
      rows[ROW.ID] = 2;
      rows[ROW.BIRTH_GENERATION] = 500;
      rows[ROW.VISUAL_KEY] = 400;
      return { rowCount: 1, ...fillAcquisition(state, columns), ...override?.(columns) };
    });
    if (sequence && !shared) {
      const outgoing = writer.takeTransfer();
      const incoming = structuredClone(outgoing, { transfer: [outgoing.buffer] });
      assert.ok(writer.returnCredit(reader.acceptTransfer(incoming)));
    }
    return reader.read();
  };
  return { state, publish };
}

for (const shared of [true, false]) {
  test(`same-packet preview preserves the exact authentic receipt and expires in simulation time (${shared ? 'shared' : 'transfer'})`, () => {
    const { state, publish } = fixture(shared);
    const view = createCombatLineAcquisitionView();
    const first = publish();
    const mark = view.apply(first, 9);
    assert.deepEqual(mark, {
      ...state.masslineAcquisition, sourceId: 2, sourceGeneration: 500, worldEpoch: 1, admissionGeneration: 9,
    });

    state.tick++;
    state.simTime += 1 / 60;
    const second = publish();
    assert.equal(second.acquisitionRevision, first.acquisitionRevision);
    assert.equal(second.acquisitionBytes, first.acquisitionBytes);
    assert.equal(view.apply(second, 9), mark);
    const rejected = publish(() => ({ rowCount: 2 }));
    assert.equal(rejected.sequence, 2);
    assert.equal(view.apply(rejected, 9), mark);

    state.masslineAcquisition = { ...state.masslineAcquisition,
      selected: { ...state.masslineAcquisition.selected, status: 'blocked', reason: 'blocked' }, reason: 'blocked' };
    state.tick++;
    const blocked = view.apply(publish(), 9);
    assert.equal(blocked.selected.status, 'blocked');
    assert.equal(blocked.publishedTick, 81);
    assert.equal(blocked.selected.occupantGeneration, 806);
    assert.equal(view.apply(second, 9), blocked, 'a delayed ready mark cannot replace a newer blocked mark');
    state.tick += 30;
    state.simTime = 2;
    const expired = publish();
    assert.equal(expired.rowCount, 1);
    assert.equal(view.apply(expired, 9), null);
    assert.equal(view.apply(second, 10), null, 'prior admission cannot rearm acquisition');
  });
}

test('unusable preview receipts clear independently of successful actor publication', () => {
  const { state, publish } = fixture(false);
  const view = createCombatLineAcquisitionView();
  const first = publish();
  assert.ok(view.apply(first, 9));

  state.tick++;
  state.entities.set(45, { id: 45, occupantGeneration: 809 });
  assert.equal(view.apply(publish(), 9), null, 'no old mark over a recycled target');
  state.entities.set(45, { id: 45, occupantGeneration: 806 });
  state.entities.set(2, { id: 2, occupantGeneration: 501 });
  assert.equal(view.apply(publish(), 9), null, 'same receipt cannot move to a new player life');

  state.masslineAcquisition = { ...published(), selected: null, alternatives: [], intent: null, reason: 'no-target' };
  const noMark = view.apply(publish(), 9);
  assert.equal(noMark.selected, null);
  assert.equal(noMark.reason, 'no-target');

  state.masslineAcquisition = { ...published(), selected: { ...published().selected, targetLabel: '𐍈'.repeat(5000) } };
  assert.equal(view.apply(publish(), 9), null);
  state.masslineAcquisition = { ...published(), get selected() { throw new Error('bad preview'); } };
  const withoutPreview = publish();
  assert.equal(withoutPreview.rowCount, 1);
  assert.equal(withoutPreview.sequence, 6);
  assert.equal(view.apply(withoutPreview, 9), null);
  const malformed = publish(({ acquisition }) => {
    acquisition[0] = 255;
    return { acquisitionRevision: 900, acquisitionLength: 1, acquisitionSourceGeneration: 501 };
  });
  assert.equal(malformed.rowCount, 1);
  assert.equal(view.apply(malformed, 9), null);
});
