import assert from 'node:assert/strict';
import test from 'node:test';

import {
  COMBAT_DRAW_PACKET_SCHEMA, COMBAT_DRAW_ROW,
  createCombatDrawPacketWriter,
} from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { createCombatLineAcquisitionWriter } from '../src/runtime/combatLineFrames.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { createRepresentativeCombatActorWriter, createRepresentativeCombatActorView,
  REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { feedCombatTable } from './helpers/combatTableFeed.mjs';

function harness() {
  const bolt = (id, ownerId) => ({
    id, occupantGeneration: 1, type: 'projectile', alive: true, ownerId, radius: 0.5, team: 1,
    pos: { x: 0, y: 0, z: 8 }, vel: { x: 60, y: 0, z: 0 }, data: { weaponId: 'wpn_pulse_laser_m' },
  });
  const mine = bolt(24, 2);
  const theirs = bolt(25, 7);
  const state = { tick: 10, entityIndex: { ready: true, projectiles: [mine, theirs] } };
  const writer = createCombatDrawPacketWriter(null, { capacity: 4 });
  const fill = createProjectileDrawWriter();
  const view = createCommittedCombatFrameView();
  const reader = view.createReader(() => 2, () => 0);
  // Frozen steps advance the tick counter but not sim time, so the two are not 60:1.
  const TICK_OFFSET = 4000;
  function commit(tick) {
    state.tick = TICK_OFFSET + tick;
    mine.pos.x = theirs.pos.x = tick - 10;
    assert.ok(writer.write({
      schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1,
      scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 2, lifecycleGeneration: 0,
      adventureSceneRevision: 0,
      coverageTick: state.tick, gameplayCommit: state.tick, physicsCommit: state.tick, simTime: tick / 60,
      timeOrigin: 10000, monotonicMs: tick * 1000 / 60,
      resolvedInputSequence: tick, outcomeSequence: tick, playerId: 2,
    }, columns => fill(state, columns)));
    assert.ok(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())));
    const accepted = reader.read();
    assert.equal(view.applyAccepted(accepted, 2), true);
    feedCombatTable(view, accepted);
  }
  const x = (id) => view.projectiles.entities.find(entity => entity.id === id)?.pos.x;
  return { view, commit, x, TICK_OFFSET };
}

test('actors sample once per clock and keep exact lives through reorder and reuse', t => {
  const { rock } = makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.25, { beside: 0 });
  const a = { ...rock, id: 281, occupantGeneration: 7, alive: true, flags: {} };
  const b = { ...a, id: 282, occupantGeneration: 8 };
  const append = createRepresentativeCombatActorWriter();
  const view = createRepresentativeCombatActorView();
  const rows = new Float64Array(COMBAT_DRAW_ROW.STRIDE * 2);
  const publish = (tick, entityList) => {
    const entities = new Map(entityList.map(e => [e.id, e]));
    const rowCount = append({ tick, entities, entityList }, { rows, capacity: 2 });
    assert.equal(view.apply({ rows, rowCount, epoch: 1, sequence: tick, coverageTick: tick,
      simTime: tick / 60, scope: REPRESENTATIVE_COMBAT_SCOPE }), true);
    append.confirmPublication();
  };
  publish(1, [a, b]);
  const actor = view.byId.get(a.id);
  const rebuilds = t.mock.method(view.byId, 'clear');
  publish(2, [a, b]);
  assert.equal(rebuilds.mock.callCount(), 0);
  const iterate = view.entities[Symbol.iterator] = t.mock.fn(Array.prototype[Symbol.iterator]);
  view.presentAt(1.5 / 60);
  view.presentAt(1.5 / 60);
  assert.equal(iterate.mock.callCount(), 1);
  publish(3, [b, a]);
  view.presentAt(1.5 / 60);
  assert.equal(view.entities[1], actor);
  assert.equal(view.removedAt(a.id, 7), null);
  publish(4, [{ ...a, occupantGeneration: 9 }]);
  assert.equal(view.removedAt(a.id, 7).tick, 4);
  assert.equal(view.removedAt(b.id, 8).tick, 4);
  assert.equal(view.owns(a.id, 9), true);
  assert.equal(view.owns(b.id, 8), false);
});

test('the player and enemy bolts and their impact cues share one presented time', () => {
  const { view, commit, x, TICK_OFFSET } = harness();
  for (let tick = 10; tick <= 20; tick++) commit(tick);

  // Even if a caller supplies the former player lead argument it cannot advance a bolt.
  for (const tick of [14, 14.25, 14.5, 15.75, 16]) {
    assert.equal(view.presentOnClock(tick / 60, 19.5 / 60), true);
    assert.ok(Math.abs(x(25) - (tick - 10)) < 1e-9, `enemy bolt at presented tick ${tick}: ${x(25)}`);
    assert.equal(x(24), x(25));
    assert.equal(view.presentedTimeS, tick / 60);
  }
  const coverage = view.outcomeCoverage();
  assert.equal(coverage.presentedTick, TICK_OFFSET + 16, 'cue ticks come from the committed samples');
  assert.equal(coverage.leadTick, coverage.presentedTick);
  assert.equal(view.onDrawnClock, true);
});

test('a commit landing between frames re-reads the same drawn moment and the own-clock call does not move it', () => {
  const { view, commit, x } = harness();
  for (let tick = 10; tick <= 20; tick++) commit(tick);
  assert.equal(view.presentOnClock(16 / 60), true);
  commit(21);
  view.present(10000 + 21 * 1000 / 60, 1, true);
  assert.equal(view.presentedTimeS, 16 / 60);
  assert.ok(Math.abs(x(25) - 6) < 1e-9);
});

test('the surface owns pacing: a re-seat is followed exactly, and a clock from another stream is refused', () => {
  const { view, commit, x } = harness();
  for (let tick = 10; tick <= 20; tick++) commit(tick);
  assert.equal(view.presentOnClock(17 / 60), true);
  assert.equal(view.presentOnClock(15 / 60), true, 'a fence re-seat is not held back by a monotone clamp');
  assert.ok(Math.abs(x(25) - 5) < 1e-9);
  assert.equal(view.presentOnClock(900), false);
  assert.equal(view.presentOnClock(NaN), false);
  assert.equal(view.presentedTimeS, 15 / 60);
});

test('when the surface stops supplying a clock the view carries on from its own without a hold', () => {
  const { view, commit, x } = harness();
  for (let tick = 10; tick <= 20; tick++) commit(tick);
  assert.equal(view.presentOnClock(16 / 60), true);
  let wall = 10000 + 20 * 1000 / 60;
  // Paused frames and several reads inside one frame do not count against the surface.
  for (let frame = 0; frame < 40; frame++) view.present(wall += 16, 0, true);
  for (let read = 0; read < 12; read++) view.present(wall, 1, true);
  assert.equal(view.onDrawnClock, true);
  assert.equal(view.presentedTimeS, 16 / 60);
  for (let frame = 0; frame < 20; frame++) view.present(wall += 16, 1, true);
  assert.equal(view.onDrawnClock, false);
  assert.ok(view.presentedTimeS > 19 / 60, `own clock resumed near the newest commit: ${view.presentedTimeS * 60}`);
  const before = x(25);
  commit(21);
  view.present(wall += 16, 1, true);
  assert.ok(x(25) > before, 'bolts keep moving');
});

test('acquisition follows the presented clock across later receipts until their sample is visible', () => {
  const candidate = (targetId, occupantGeneration, targetLabel) => ({
    targetId, occupantGeneration, targetType: 'asteroid', targetLabel,
    context: 'precision-pick', hostileContext: false, intentLabel: 'PICK',
    confidence: 0.82, score: 0.9, rating: 'clear', status: 'ready', reason: null,
    reasons: { context: 'pick', range: 0.9 },
  });
  const receipt = (id, tick, target) => ({
    schemaVersion: 1, id, publishedTick: tick, publishedAt: tick / 60, validUntil: 40 / 60,
    selected: candidate(target.id, target.occupantGeneration, target.label),
    alternatives: [], intent: null, reason: null,
  });
  const a = { id: 45, occupantGeneration: 806, label: 'Anchor A' };
  const b = { id: 47, occupantGeneration: 910, label: 'Anchor B' };
  const state = {
    playerId: 2, tick: 0, simTime: 0, masslineAcquisition: null,
    entities: new Map([
      [2, { id: 2, alive: true, occupantGeneration: 500 }],
      [a.id, { id: a.id, alive: true, occupantGeneration: a.occupantGeneration }],
      [b.id, { id: b.id, alive: true, occupantGeneration: b.occupantGeneration }],
    ]),
  };
  const writer = createCombatDrawPacketWriter(null, { capacity: 1, attachmentCapacity: 0, cueCapacity: 0 });
  const fillAcquisition = createCombatLineAcquisitionWriter();
  const view = createCommittedCombatFrameView();
  const reader = view.createReader(() => 9, () => 0);
  const commit = (tick, nextReceipt) => {
    state.tick = tick;
    state.simTime = tick / 60;
    state.masslineAcquisition = nextReceipt;
    assert.ok(writer.write({
      schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1,
      scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 9, lifecycleGeneration: 0,
      adventureSceneRevision: 0,
      coverageTick: tick, gameplayCommit: tick, physicsCommit: tick, simTime: state.simTime,
      timeOrigin: 1, monotonicMs: 1,
      resolvedInputSequence: tick, outcomeSequence: tick, playerId: state.playerId,
    }, columns => ({ rowCount: 0, ...fillAcquisition(state, columns) })));
    assert.ok(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())));
    const accepted = reader.read();
    assert.equal(view.applyAccepted(accepted, 9), true);
  };
  commit(10, receipt('acq-a', 10, a));
  assert.equal(view.presentOnClock(10 / 60), true);
  const held = view.acquisition;
  assert.equal(held.selected.targetId, 45);
  assert.equal(held.selected.occupantGeneration, 806);
  commit(20, receipt('acq-b', 20, b));
  assert.equal(view.acquisition.selected.targetId, 45, 'newer receipt holds until its presented time');
  assert.equal(view.acquisition.selected.occupantGeneration, 806);
  assert.equal(view.presentOnClock(15 / 60), true);
  assert.equal(view.acquisition.selected.targetId, 45);
  assert.equal(view.acquisition.selected.occupantGeneration, 806);
  assert.equal(view.presentOnClock(20 / 60), true);
  assert.equal(view.acquisition.selected.targetId, 47);
  assert.equal(view.acquisition.selected.occupantGeneration, 910);
  commit(30, null);
  assert.equal(view.acquisition.selected.targetId, 47, 'empty sample waits for its presented time');
  assert.equal(view.presentOnClock(25 / 60), true);
  assert.equal(view.acquisition.selected.targetId, 47);
  assert.equal(view.presentOnClock(30 / 60), true);
  assert.equal(view.acquisition, null);
});
