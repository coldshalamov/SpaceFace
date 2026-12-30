import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter,
} from '../src/core/renderTable.js';
import { createLiveFlightStep } from '../src/runtime/liveFlightStep.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import {
  createProjectileDrawView,
  createProjectileDrawWriter,
} from '../src/runtime/projectileDrawFrames.js';
import { resolveWeaponRecipe, weaponDrawRecipe } from '../src/render/weapons/recipes.js';

function feedRenderTable(view, snapshot) {
  const worldEpoch = snapshot.combat?.epoch ?? snapshot.epoch;
  view.projectiles.applyTable(snapshot, worldEpoch);
  view.beams.applyTable(snapshot);
  view.line.applyTable(snapshot, worldEpoch);
}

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

test('a journal rebuild requested by the committed step finishes before publication', () => {
  const order = [];
  const flight = createLiveFlightStep({
    step: () => { order.push('step'); return 'gameplay'; },
    currentTick: () => 1,
    nativeCompleted: () => true,
    beforePublish: () => { order.push('beforePublish'); },
    publish: () => { order.push('publish'); return true; },
  });
  flight.advance(1 / 60);
  assert.deepEqual(order, ['step', 'beforePublish', 'publish']);
});

test('a held new-game prelude publication skips without counting a failure', () => {
  let publishes = 0;
  const flight = createLiveFlightStep({
    step: () => 'gameplay',
    currentTick: () => 1,
    nativeCompleted: () => true,
    beforePublish: () => false,
    publish: () => { publishes++; return true; },
  });
  flight.advance(1 / 60);
  assert.equal(publishes, 0);
  assert.equal(flight.diagnostics().publication, 0);
  assert.equal(flight.diagnostics().publicationFailures, 0);
});

test('a picture feed that stays dead faults the lane with its own error; one that recovers does not', () => {
  let publish = () => { throw new Error('beam rows unreadable'); };
  let ready = true;
  let held = false;
  const make = () => createLiveFlightStep({
    step: () => 'gameplay', currentTick: () => 1, nativeCompleted: () => true,
    beforePublish: () => ready, pictureHeld: () => held, publish: () => publish(),
  });
  const run = (flight, steps) => { for (let i = 0; i < steps; i++) flight.advance(1 / 60); };

  const dead = make();
  run(dead, 59);
  assert.equal(dead.diagnostics().fault, null, 'under a second of trouble is ridden out');
  assert.throws(() => dead.advance(1 / 60), /beam rows unreadable/);
  assert.throws(() => dead.advance(1 / 60), /beam rows unreadable/, 'a faulted lane stays faulted');

  const recovering = make();
  run(recovering, 59);
  const broken = publish;
  publish = () => true;
  run(recovering, 1);
  publish = broken;
  run(recovering, 59);
  assert.equal(recovering.diagnostics().fault, null, 'one good picture starts the count again');

  const withheld = make();
  held = true;
  run(withheld, 200);
  assert.equal(withheld.diagnostics().fault, null, 'a picture withheld on purpose is not a dead feed');

  held = false;
  ready = false;
  const rosterless = make();
  run(rosterless, 59);
  assert.throws(() => rosterless.advance(1 / 60), /journal could not be rebuilt/);
  assert.equal(rosterless.diagnostics().publicationFailures, 0, 'a missing roster is not a table failure');
});

test('a rebuild error before publication propagates instead of becoming a publish failure', () => {
  const flight = createLiveFlightStep({
    step: () => 'gameplay',
    currentTick: () => 1,
    nativeCompleted: () => true,
    beforePublish: () => { throw new Error('journal rebuild failed'); },
    publish: () => { throw new Error('publication must not run'); },
  });
  assert.throws(() => flight.advance(1 / 60), /journal rebuild failed/);
  assert.equal(flight.diagnostics().publicationFailures, 0);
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

test('the table draw sample brings a projectile and its authored recipe into an empty view', () => {
  const projectile = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: 2, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  };
  const state = {
    tick: 50, playerId: 2, entities: new Map(), entityList: [],
    entityIndex: { ready: true, projectiles: [projectile] },
  };
  const table = createRenderTable({ shared: false, capacity: 4 });
  const writer = createRenderTableWriter(table, { groups: { projectiles: createProjectileDrawWriter() } });
  const reader = createRenderTableReader(table);
  const display = createProjectileDrawView();
  function displayLatest() {
    writer.writeTick(state, state.tick, state.tick / 60, 100);
    assert.equal(writer.getStats().writeErrors, 0);
    assert.equal(writer.getStats().groupErrors, 0);
    const { snapshot } = reader.read();
    assert.ok(display.applyTable(snapshot, snapshot.epoch));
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

test('a refused actor fill keeps the committed shots and receipt through slot reuse', () => {
  const projectile = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: 2, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  };
  const actorEntity = {
    id: 7, alive: true, type: 'ship', occupantGeneration: 1,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, data: {},
  };
  const state = {
    tick: 50, playerId: 2, simTime: 50 / 60,
    entities: new Map([[actorEntity.id, actorEntity], [projectile.id, projectile]]),
    entityList: [actorEntity, projectile],
    entityIndex: { ready: true, projectiles: [projectile] },
  };
  const table = createRenderTable({ shared: false, capacity: 4 });
  const fill = createProjectileDrawWriter();
  const journal = { activePoseEntities: () => state.entityList, getActiveGeneration: () => 1 };
  let refuseActorPacket = false;
  // The RTB2 writer publishes a tick atomically: a refused actor fill publishes no slot and counts a
  // write error, so the accepted picture and its bolts stay untouched.
  const actors = {
    begin() {},
    writeActor(_state, entity, rows, at, R) {
      if (refuseActorPacket) throw new Error('refused actor packet');
      if (entity.id !== 7) return false;
      rows[at + R.BIRTH_GENERATION] = 1;
      rows[at + R.BIRTH_TICK] = 50;
      rows[at + R.VISUAL_KEY] = 1_000_000_000;
      return true;
    },
    playerRecipe: () => null,
    confirmPublication() {},
  };
  const writer = createRenderTableWriter(table, { actors, groups: { projectiles: fill } });
  const reader = createRenderTableReader(table);
  const display = createCommittedCombatFrameView();
  let sequence = 0;
  let lastSnapshot = null;

  function publish(options = {}) {
    state.simTime = state.tick / 60;
    refuseActorPacket = Boolean(options.handback || options.unknownVisual || (options.version ?? 1) !== 1);
    const combat = {
      epoch: 1, sequence: ++sequence, admissionGeneration: 2,
      gameplayCommit: state.tick, physicsCommit: state.tick,
      resolvedInputSequence: state.tick, outcomeSequence: state.tick,
      stepCount: state.tick, timeOrigin: 1, monotonicMs: state.tick * 1000 / 60,
    };
    writer.writeTick(state, state.tick, state.simTime, 0, journal, { lifecycleGeneration: 0 }, null, combat);
    refuseActorPacket = false;
    lastSnapshot = reader.read().snapshot;
    return lastSnapshot.combat;
  }

  const first = publish();
  const firstSnapshot = lastSnapshot;
  assert.equal(display.applyAccepted(first, 2), true);
  feedRenderTable(display, firstSnapshot);
  assert.equal(display.projectiles.entities[0].pos.x, 2);
  state.tick++;
  assert.equal(publish({ handback: true }), first);
  state.tick++;
  assert.equal(publish({ version: 2 }), first);
  state.tick++;
  assert.equal(publish({ unknownVisual: true }), first);
  assert.equal(writer.getStats().writeErrors, 3);
  for (const tick of [54, 55, 56]) {
    state.tick = tick;
    projectile.pos.x += 2;
    assert.equal(publish().coverageTick, tick);
  }
  assert.equal(lastSnapshot.combat.coverageTick, 56, 'the reader advanced to the newest publication');
  assert.equal(display.observation.coverageTick, 50);
  assert.equal(display.observation.outcomeSequence, 50);
  assert.equal(display.projectiles.entities[0].pos.x, 2);

  const nextSnapshot = reader.read().snapshot;
  assert.equal(display.applyAccepted(nextSnapshot.combat, 2), true);
  feedRenderTable(display, nextSnapshot);
  assert.equal(display.observation.coverageTick, 56);
  assert.equal(display.projectiles.entities[0].pos.x, 8);
});

test('parked window defers a dense projectile sample and restores exact positions on handback', () => {
  const projectiles = Array.from({ length: 64 }, (_, index) => ({
    id: 100 + index, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: index, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  }));
  const state = {
    tick: 50, playerId: 2, simTime: 50 / 60, entities: new Map(), entityList: [],
    entityIndex: { ready: true, projectiles },
  };
  const table = createRenderTable({ shared: false, capacity: 64 });
  const fill = createProjectileDrawWriter();
  const actors = {
    begin() {},
    writeActor: () => false,
    playerRecipe: () => null,
    confirmPublication() {},
  };
  const writer = createRenderTableWriter(table, { actors, groups: { projectiles: fill } });
  const reader = createRenderTableReader(table);
  const baseline = createCommittedCombatFrameView();
  const parked = createCommittedCombatFrameView();
  const positions = view => view.projectiles.entities.map(({ pos }) => pos.x);
  let sequence = 0;
  function accept(tick) {
    state.tick = tick;
    for (const projectile of projectiles) projectile.pos.x += 2;
    const combat = {
      epoch: 1, sequence: ++sequence, admissionGeneration: 2,
      gameplayCommit: tick, physicsCommit: tick, resolvedInputSequence: tick,
      outcomeSequence: tick, stepCount: tick,
      timeOrigin: 1, monotonicMs: tick * 1000 / 60,
    };
    writer.writeTick(state, tick, tick / 60, 0, null, { lifecycleGeneration: 0 }, null, combat);
    assert.equal(writer.getStats().writeErrors, 0);
    assert.equal(writer.getStats().groupErrors, 0);
    const snapshot = reader.read().snapshot;
    assert.equal(baseline.applyAccepted(snapshot.combat, 2), true);
    assert.equal(parked.applyAccepted(snapshot.combat, 2), true);
    feedRenderTable(baseline, snapshot);
    feedRenderTable(parked, snapshot);
    return snapshot.combat.timeOrigin + snapshot.combat.monotonicMs;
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


