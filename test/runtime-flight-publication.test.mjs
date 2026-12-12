import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveFlightStep } from '../src/runtime/liveFlightStep.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA,
  COMBAT_DRAW_ROW,
  createCombatDrawPacketReader,
  createCombatDrawPacketWriter,
  createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameReceiver, createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import {
  createProjectileDrawView,
  createProjectileDrawWriter,
  PROJECTILE_DRAW_SCOPE,
} from '../src/runtime/projectileDrawFrames.js';
import { resolveWeaponRecipe, weaponDrawRecipe } from '../src/render/weapons/recipes.js';
import { feedCombatTable } from './helpers/combatTableFeed.mjs';

test('publication failure retries one coherent step without reapplying its gameplay', () => {
  let tick = 0;
  let transientFailure = true;
  const receipts = [];
  const flight = createLiveFlightStep({
    step: () => { tick++; return 'gameplay'; },
    currentTick: () => tick,
    nativeCompleted: () => true,
    publish: (state) => {
      if (transientFailure) throw new Error('publication interrupted');
      receipts.push(state.gameplay);
      return true;
    },
  });
  flight.advance(1 / 60);
  assert.equal(flight.diagnostics().gameplay, 1);
  assert.equal(flight.diagnostics().physics, 1);
  assert.equal(flight.diagnostics().publication, 0);
  assert.equal(flight.diagnostics().publicationError, 'publication interrupted');
  transientFailure = false;
  assert.equal(flight.publishLatest(), true);
  assert.equal(flight.publishLatest(), false);
  assert.equal(tick, 1);
  assert.deepEqual(receipts, [1]);
});

test('keepalive, incomplete physics and partial step fault never publish active motion', () => {
  let tick = 0;
  let published = 0;
  let ready = false;
  const flight = createLiveFlightStep({
    step: () => {
      tick++;
      if (tick === 1) return 'keepalive';
      return 'gameplay';
    },
    currentTick: () => tick,
    canStep: () => ready,
    nativeCompleted: () => false,
    publish: () => { published++; return true; },
  });
  assert.equal(flight.advance(1 / 60), 'blockedPhysics');
  assert.equal(tick, 0);
  ready = true;
  assert.equal(flight.advance(1 / 60), 'keepalive');
  assert.throws(() => flight.advance(1 / 60), /Native physics did not complete gameplay step 2/);
  assert.throws(() => flight.advance(1 / 60), /Native physics did not complete gameplay step 2/);
  assert.equal(tick, 2);
  assert.equal(published, 0);
  assert.equal(flight.diagnostics().service, 3);
  assert.equal(flight.diagnostics().missingPhysics, 1);
  assert.equal(flight.diagnostics().gameplay, 0);
});

test('an intervening command batch cannot republish mutated state as an older commit', () => {
  let saved = false;
  const flight = createLiveFlightStep({
    step: () => 'gameplay', currentTick: () => 1, nativeCompleted: () => true,
    publish: () => saved,
  });
  flight.advance(1 / 60);
  flight.invalidatePublication();
  saved = true;
  assert.equal(flight.publishLatest(), false);
  assert.equal(flight.diagnostics().publication, 0);
});

test('complete-step p99 uses individual timings through publication and excludes service or failed publication', () => {
  let clock = 0;
  let phase = 'gameplay';
  let duration = 2;
  let publishes = true;
  const flight = createLiveFlightStep({
    now: () => clock,
    step: () => { clock += duration; return phase; },
    currentTick: () => 1,
    canStep: () => { clock++; return true; },
    nativeCompleted: () => { clock++; return true; },
    publish: () => { clock += 2; return publishes; },
  });
  phase = 'keepalive';
  duration = 20;
  flight.advance(1 / 60);
  phase = 'gameplay';
  duration = 2;
  for (let count = 0; count < 98; count++) flight.advance(1 / 60);
  const beforeSlow = clock;
  duration = 7;
  flight.advance(1 / 60);
  flight.advance(1 / 60);
  const afterSlow = clock;
  publishes = false;
  flight.advance(1 / 60);
  publishes = true;
  assert.equal(flight.publishLatest(), true);
  const all = flight.diagnostics({ fromMs: 0, toMs: clock });
  assert.equal(all.completeStepSamples, 100);
  assert.equal(all.completeStepMsP50, 6);
  assert.equal(all.completeStepMsP95, 6);
  assert.equal(all.completeStepMsP99, 11);
  assert.equal(all.completeStepOverBudget, 2);
  assert.equal(all.unpublishedSteps, 1);
  assert.equal(all.keepaliveSamples, 1);
  assert.equal(all.keepaliveMsP95, 21);
  const slow = flight.diagnostics({ fromMs: beforeSlow, toMs: afterSlow });
  assert.equal(slow.completeStepSamples, 2);
  assert.equal(slow.completeStepMsP99, 11);
  assert.equal(slow.unpublishedSteps, 0);
  assert.equal(slow.keepaliveSamples, 0);
});

test('the complete-step window signals lost timing samples at the ring limit', () => {
  let clock = 0;
  const flight = createLiveFlightStep({
    now: () => clock,
    step: () => { clock++; return 'gameplay'; },
    currentTick: () => 1,
    nativeCompleted: () => true,
    publish: () => true,
  });
  const { timingSampleLimit } = flight.diagnostics({ fromMs: 0, toMs: 0 });
  assert.equal(timingSampleLimit, 4096);
  for (let count = 0; count <= timingSampleLimit; count++) flight.advance(1 / 60);
  const all = flight.diagnostics({ fromMs: 0, toMs: clock });
  assert.equal(all.completeStepSamples, timingSampleLimit);
  assert.equal(all.timingWindowTruncated, 1);
  const retained = flight.diagnostics({ fromMs: 1, toMs: clock });
  assert.equal(retained.completeStepSamples, timingSampleLimit);
  assert.equal(retained.timingWindowTruncated, 0);
});

test('the extended worker window retains every 60 Hz step during the two-minute capture', () => {
  let clock = 0;
  const flight = createLiveFlightStep({
    extendedTiming: true,
    now: () => clock,
    step: () => { clock++; return 'gameplay'; },
    currentTick: () => 1,
    nativeCompleted: () => true,
    publish: () => true,
  });
  // Seed the ring with earlier work so reading the target window crosses a wrap.
  for (let count = 0; count < 3000; count++) flight.advance(1 / 60);
  const fromMs = clock;
  for (let count = 0; count < 7200; count++) flight.advance(1 / 60);
  const window = flight.diagnostics({ fromMs, toMs: clock });
  assert.equal(window.timingSampleLimit, 8192);
  assert.equal(window.completeStepSamples, 7200);
  assert.equal(window.completeStepMsP95, 1);
  assert.equal(window.timingWindowTruncated, 0);
});

test('the transferable draw sample brings a projectile and its authored recipe into an empty view', () => {
  const projectile = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: 2, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  };
  const state = { tick: 50, entityIndex: { ready: true, projectiles: [projectile] } };
  const writer = createCombatDrawPacketWriter(null, { capacity: 4, attachmentCapacity: 0, cueCapacity: 0 });
  const fill = createProjectileDrawWriter();
  const reader = createCombatDrawPacketReader();
  const display = createProjectileDrawView();
  function displayLatest() {
    assert.ok(writer.write({
      schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1, scope: PROJECTILE_DRAW_SCOPE,
      coverageTick: state.tick, gameplayCommit: state.tick, physicsCommit: state.tick, simTime: state.tick / 60,
      timeOrigin: 0, monotonicMs: 100, resolvedInputSequence: 0, outcomeSequence: 0, playerId: 2,
    }, (columns) => fill(state, columns)));
    const transfer = writer.takeTransfer();
    assert.ok(writer.returnCredit(reader.acceptTransfer(transfer)));
    display.apply(reader.read());
  }
  displayLatest();
  assert.equal(weaponDrawRecipe(display.entities[0].weaponDrawKey), resolveWeaponRecipe(projectile.data.weaponId, projectile.data));
  assert.equal(display.entities[0].pos.x, 2);
  state.tick++;
  projectile.pos.x = 4;
  displayLatest();
  assert.equal(display.entities[0].pos.x, 4);
  display.presentAt((state.tick - 0.5) / 60);
  assert.ok(Math.abs(display.entities[0].pos.x - 3) < 1e-9, 'the same life is drawn between its commits');
  state.tick += 2;
  projectile.occupantGeneration++;
  projectile.pos.x = 40;
  displayLatest();
  display.presentAt(state.tick / 60);
  assert.equal(display.entities[0].occupantGeneration, 2);
  assert.equal(display.entities[0].pos.x, 40, 'a new life never blends from the old one');
  state.tick++;
  projectile.alive = false;
  displayLatest();
  assert.equal(display.entities.length, 1, 'a bolt stays drawn until the presented clock reaches its last tick');
  display.presentAt(state.tick / 60);
  assert.equal(display.entities.length, 0);
});

test('a refused actor packet keeps the committed shots and receipt through wire buffer reuse', () => {
  const projectile = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: 2, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  };
  const state = { tick: 50, entityIndex: { ready: true, projectiles: [projectile] } };
  const writer = createCombatDrawPacketWriter(null, { capacity: 4 });
  const fill = createProjectileDrawWriter();
  const display = createCommittedCombatFrameView();
  const reader = display.createReader(() => 2);

  function publish(options = {}) {
    assert.ok(writer.write({
      schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: options.version ?? 1,
      scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 2,
      coverageTick: state.tick, gameplayCommit: state.tick, physicsCommit: state.tick, simTime: state.tick / 60,
      timeOrigin: 1, monotonicMs: state.tick * 1000 / 60,
      resolvedInputSequence: state.tick, outcomeSequence: state.tick, playerId: 2,
    }, (columns) => {
      const counts = fill(state, columns);
      if (options.handback) columns.rows[COMBAT_DRAW_ROW.FLAGS] = 1024;
      if (options.unknownVisual) columns.rows[COMBAT_DRAW_ROW.VISUAL_KEY] = 999_999;
      return counts;
    }));
    const transfer = writer.takeTransfer();
    if (options.apparentTick) new Float64Array(transfer.buffer)[12] = options.apparentTick;
    assert.ok(writer.returnCredit(reader.acceptTransfer(transfer)));
    return reader.read();
  }

  const first = publish();
  assert.equal(display.applyAccepted(first, 2), true);
  feedCombatTable(display, first);
  assert.equal(display.projectiles.entities[0].pos.x, 2);
  const injected = { ...first, sequence: first.sequence + 1, coverageTick: 51, simTime: 51 / 60, rows: first.rows.slice() };
  injected.rows[COMBAT_DRAW_ROW.VISUAL_KEY] = 999_999;
  assert.equal(display.projectiles.apply(injected), undefined, 'direct input still checks its visual keys');
  assert.equal(display.projectiles.newestTimeS, 50 / 60);
  state.tick++;
  assert.equal(publish({ handback: true, apparentTick: 200 }), first);
  state.tick++;
  assert.equal(publish({ version: 2, apparentTick: 200 }), first);
  state.tick++;
  assert.equal(publish({ unknownVisual: true }), first);
  assert.equal(reader.getStats().invalid, 3);
  for (const tick of [54, 55, 56]) {
    state.tick = tick;
    projectile.pos.x += 2;
    assert.equal(publish().coverageTick, tick);
  }
  assert.equal(first.coverageTick, 56, 'the wire reader reused its first frame object');
  assert.equal(display.observation.coverageTick, 50);
  assert.equal(display.observation.outcomeSequence, 50);
  assert.equal(display.projectiles.entities[0].pos.x, 2);

  const next = reader.read();
  assert.equal(display.applyAccepted(next, 2), true);
  feedCombatTable(display, next);
  assert.equal(display.observation.coverageTick, 56);
  assert.equal(display.projectiles.entities[0].pos.x, 8);
});

test('parked window defers a dense projectile sample and restores exact positions on handback', () => {
  const projectiles = Array.from({ length: 64 }, (_, index) => ({
    id: 100 + index, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: index, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  }));
  const state = { tick: 50, entityIndex: { ready: true, projectiles } };
  const writer = createCombatDrawPacketWriter(null, { capacity: 64 });
  const fill = createProjectileDrawWriter();
  const baseline = createCommittedCombatFrameView();
  const parked = createCommittedCombatFrameView();
  const reader = baseline.createReader(() => 2);
  const positions = view => view.projectiles.entities.map(({ pos }) => pos.x);
  function accept(tick) {
    state.tick = tick;
    for (const projectile of projectiles) projectile.pos.x += 2;
    assert.ok(writer.write({
      schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1,
      scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 2,
      coverageTick: tick, gameplayCommit: tick, physicsCommit: tick, simTime: tick / 60,
      timeOrigin: 1, monotonicMs: tick * 1000 / 60, playerId: 2,
      resolvedInputSequence: tick, outcomeSequence: tick,
    }, columns => fill(state, columns)));
    assert.ok(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())));
    const frame = reader.read();
    assert.equal(baseline.applyAccepted(frame, 2), true);
    assert.equal(parked.applyAccepted(frame, 2), true);
    feedCombatTable(baseline, frame);
    feedCombatTable(parked, frame);
    return frame.timeOrigin + frame.monotonicMs;
  }
  accept(50);
  const sampledAt = accept(51);
  const accepted = positions(parked);
  baseline.present(sampledAt);
  parked.present(sampledAt, 1, false);
  assert.deepEqual(positions(parked), accepted);
  assert.notDeepEqual(positions(baseline), accepted, 'the deferral avoided real interpolation writes');
  parked.presentPendingProjectiles();
  assert.deepEqual(positions(parked), positions(baseline));
  parked.present(sampledAt + 5, 1, false);
  const newestSampleAt = accept(52);
  parked.present(newestSampleAt, 0, false);
  baseline.present(newestSampleAt, 0);
  parked.presentPendingProjectiles();
  assert.deepEqual(positions(parked), positions(baseline), 'a superseded deferred sample cannot overwrite a newer held commit');
});

test('future transfer and shared epochs must validate a picture before displacing the current reader', () => {
  const view = createCommittedCombatFrameView();
  const receiver = createCommittedCombatFrameReceiver(view, () => 2);
  const writer = createCombatDrawPacketWriter(null, { capacity: 4 });
  const descriptor = createSharedCombatDrawPacket(4);
  const sharedWriter = createCombatDrawPacketWriter(descriptor);
  const meta = (epoch, tick, contentVersion = 1) => ({
    schema: COMBAT_DRAW_PACKET_SCHEMA, scope: REPRESENTATIVE_COMBAT_SCOPE,
    epoch, contentVersion, admissionGeneration: 2, lifecycleGeneration: tick, coverageTick: tick,
    gameplayCommit: tick, physicsCommit: tick, simTime: tick / 60,
    timeOrigin: 1, monotonicMs: tick * 1000 / 60,
    resolvedInputSequence: tick, outcomeSequence: tick, playerId: 2,
  });
  const empty = () => ({ rowCount: 0 });
  function postTransfer(tick) {
    assert.ok(writer.write(meta(1, tick), empty));
    assert.ok(writer.returnCredit(receiver.acceptTransfer({
      ...writer.takeTransfer(), admissionGeneration: 2, workerSentAtMs: 1000 + tick,
    })));
    const received = receiver.getStats().latestTransfer;
    assert.equal(received.coverageTick, tick);
    assert.equal(received.committedAtMs, 1 + tick * 1000 / 60);
    assert.equal(received.sentAtMs, 1000 + tick);
    assert.ok(Number.isFinite(received.receivedAtMs));
    assert.notEqual(receiver.getStats().sampledTransfer?.coverageTick, tick);
    const sample = receiver.read();
    assert.equal(sample.coverageTick, tick);
    assert.equal(sample.lifecycleGeneration, tick);
    const sampled = receiver.getStats().sampledTransfer;
    assert.equal(sampled.coverageTick, tick);
    assert.ok(sampled.sampledAtMs >= received.receivedAtMs);
    receiver.read();
    assert.equal(receiver.getStats().sampledTransfer, sampled);
  }

  postTransfer(50);
  const invalidTransfer = { epoch: 10, sequence: 1, admissionGeneration: 2, buffer: new ArrayBuffer(1) };
  assert.equal(receiver.acceptTransfer(invalidTransfer), invalidTransfer);
  assert.equal(receiver.getStats().latestTransfer.coverageTick, 50);
  assert.equal(receiver.bindShared({ epoch: 9, admissionGeneration: 2, descriptor: {} }), false);
  assert.equal(receiver.bindShared({ epoch: 2, admissionGeneration: 2, descriptor }), true);
  assert.ok(sharedWriter.write(meta(2, 16, 9), empty));
  postTransfer(51);
  assert.equal(receiver.getStats().mode, 'transfer');
  assert.equal(receiver.getStats().refusedTransitions, 2);
  assert.equal(receiver.getStats().stagedSharedInvalid, 1);

  assert.ok(sharedWriter.write(meta(2, 17), empty));
  const shared = receiver.read();
  assert.equal(shared.epoch, 2);
  assert.equal(shared.coverageTick, 17);
  assert.equal(shared.lifecycleGeneration, 17);
  assert.equal(receiver.getStats().mode, 'shared');
  assert.equal(receiver.getStats().latestTransfer, null);
  assert.equal(receiver.getStats().sampledTransfer, null);
});
