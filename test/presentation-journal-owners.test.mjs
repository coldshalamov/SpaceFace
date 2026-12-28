import assert from 'node:assert/strict';
import test from 'node:test';

import { core } from '../src/core/coreSystem.js';
import { dropDressingRow, dropDressingSector, insertDressingRow } from '../src/world/dressingTable.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  createPresentationJournal,
  createPresentationJournalRecord,
  PRESENTATION_JOURNAL_KINDS,
} from '../src/core/presentationJournal.js';
import { DIRTY, markDirty } from '../src/core/dirtyJournal.js';
import { LOOP_FIXED_DT } from '../src/core/loop.js';

function recordAt(journal, sequence) {
  const record = createPresentationJournalRecord();
  assert.equal(journal.copySequence(sequence, record), true);
  return { ...record };
}

test('core publishes presentation identity, visual, transform, destroy, and run boundaries', () => {
  const state = createGameState(12345);
  const bus = createBus();
  const presentationJournal = createPresentationJournal(8);
  const helpers = {};
  core.init({ state, bus, helpers, presentationJournal });

  try {
    const ship = helpers.spawnEntity({
      type: 'ship',
      pos: { x: 10, z: -4 },
      ttl: Infinity,
      data: {},
    });
    assert.equal(presentationJournal.getWriteSequence(), 1);

    core.preStep(LOOP_FIXED_DT, state);
    // Pose writers mark DIRTY.POSE (or carry velocity so preStep marks it) — the quiet-clock
    // sweep no longer re-diffs every movable, so a bare pos write is invisible by design.
    ship.pos.x = 14;
    ship.rot = 0.5;
    markDirty(state, ship.id, DIRTY.POSE);
    bus.emit('ship:appearanceChanged', { id: ship.id });
    core.lifetimeSweep(LOOP_FIXED_DT, state);

    core.preStep(LOOP_FIXED_DT, state);
    ship.alive = false;
    core.lifetimeSweep(LOOP_FIXED_DT, state);

    assert.deepEqual([
      recordAt(presentationJournal, 1).kind,
      recordAt(presentationJournal, 2).kind,
      recordAt(presentationJournal, 3).kind,
      recordAt(presentationJournal, 4).kind,
    ], [
      PRESENTATION_JOURNAL_KINDS.SPAWN,
      PRESENTATION_JOURNAL_KINDS.VISUAL,
      PRESENTATION_JOURNAL_KINDS.TRANSFORM,
      PRESENTATION_JOURNAL_KINDS.DESTROY,
    ]);
    assert.equal(recordAt(presentationJournal, 1).tick, 0);
    assert.equal(recordAt(presentationJournal, 2).tick, 1);
    assert.equal(recordAt(presentationJournal, 2).x, 14);
    assert.equal(recordAt(presentationJournal, 3).x, 14);
    assert.equal(recordAt(presentationJournal, 4).tick, 2);
    assert.equal(state.entities.has(ship.id), false);

    bus.emit('game:new', {});
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getPendingCount(), 0);
    assert.equal(presentationJournal.getDiagnostics().rebuildReason, 'game-new');
  } finally {
    core.destroy();
  }
});

test('game:started suppression is scoped to the matching completed new-game rebuild', () => {
  const state = createGameState(55555);
  const bus = createBus();
  const presentationJournal = createPresentationJournal(16);
  const helpers = {};
  core.init({ state, bus, helpers, presentationJournal });
  const settle = () => assert.equal(presentationJournal.rebuildFrom([], 0), true);
  const requestSerial = () => presentationJournal.getRebuildRequestSerial();

  try {
    // The forwarded prelude alone does not arm suppression; the boot request does.
    bus.emit('game:new', {});
    assert.equal(presentationJournal.getRebuildReason(), 'game-new');
    bus.emit('game:newGame', { seed: 1 });
    const bootSerial = requestSerial();
    settle();
    bus.emit('game:started', {});
    assert.equal(presentationJournal.needsRebuild(), false);
    assert.equal(requestSerial(), bootSerial, 'the matching completed boot suppresses game:started');

    // A boot-internal rebuild side effect (scene materialize) still belongs to the
    // same single boot rebuild and does not unscope the game:started suppression.
    bus.emit('game:newGame', { seed: 7 });
    helpers.requestPresentationRebuild('sector-materialize');
    assert.equal(presentationJournal.getRebuildReason(), 'sector-materialize');
    settle();
    bus.emit('game:started', {});
    assert.equal(presentationJournal.needsRebuild(), false);

    // Repeated preludes before the boot coalesce into that boot's one expectation.
    bus.emit('game:new', {});
    bus.emit('game:new', {});
    bus.emit('game:newGame', { seed: 2 });
    const duplicateSerial = requestSerial();
    settle();
    bus.emit('game:started', {});
    assert.equal(presentationJournal.needsRebuild(), false);
    assert.equal(requestSerial(), duplicateSerial);

    // A failed boot rebuild stays pending and game:started requests the retry.
    bus.emit('game:newGame', { seed: 3 });
    const rebuildFrom = presentationJournal.rebuildFrom;
    presentationJournal.rebuildFrom = () => false;
    assert.equal(presentationJournal.rebuildFrom([], 0), false);
    presentationJournal.rebuildFrom = rebuildFrom;
    bus.emit('game:started', {});
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getRebuildReason(), 'game-started');
    settle();

    // An unrelated rebuild after the boot request owns the latest serial: game:started
    // must not suppress its own rebuild.
    bus.emit('game:newGame', { seed: 4 });
    settle();
    bus.emit('world:playerRelocated', {});
    assert.equal(presentationJournal.getRebuildReason(), 'player-relocated');
    settle();
    bus.emit('game:started', {});
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getRebuildReason(), 'game-started');
    settle();

    // A failed or cancelled launch clears the expectation for a later game:started.
    bus.emit('game:newGame', { seed: 5 });
    bus.emit('game:startFailed', { code: 'cancelled' });
    settle();
    bus.emit('game:started', {});
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getRebuildReason(), 'game-started');
    settle();

    // A still-pending boot request is not suppressed; game:started updates its reason
    // and the same single rebuild follows.
    const beforeFinal = requestSerial();
    bus.emit('game:newGame', { seed: 6 });
    assert.equal(requestSerial(), beforeFinal + 1);
    bus.emit('game:started', {});
    assert.equal(requestSerial(), beforeFinal + 2);
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getRebuildReason(), 'game-started');
    settle();

    // A late failure receipt from an earlier launch may clear the current
    // expectation, but it must never let the current game:started swallow a
    // rebuild: the safe result is one owned game-started rebuild, not stale rows.
    bus.emit('game:newGame', { seed: 8 });
    settle();
    bus.emit('game:startFailed', { transitionGeneration: 7 });
    bus.emit('game:started', {});
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getRebuildReason(), 'game-started');
    settle();
    assert.equal(presentationJournal.needsRebuild(), false);
  } finally {
    core.destroy();
  }
});

test('docked flight stops transform publication and rebuilds on undock', () => {
  const state = createGameState(22222);
  const bus = createBus();
  const presentationJournal = createPresentationJournal(16);
  const helpers = {};
  core.init({ state, bus, helpers, presentationJournal });

  try {
    const ship = helpers.spawnEntity({
      type: 'ship',
      pos: { x: 0, z: 0 },
      ttl: Infinity,
      data: {},
    });
    const afterSpawn = presentationJournal.getWriteSequence();
    state.ui.docked = true;
    core.preStep(LOOP_FIXED_DT, state);
    ship.pos.x = 40;
    core.lifetimeSweep(LOOP_FIXED_DT, state);
    assert.equal(presentationJournal.getWriteSequence(), afterSpawn);
    assert.equal(presentationJournal.needsRebuild(), false);

    state.ui.docked = false;
    core.preStep(LOOP_FIXED_DT, state);
    core.lifetimeSweep(LOOP_FIXED_DT, state);
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getDiagnostics().rebuildReason, 'undock-resume');
  } finally {
    core.destroy();
  }
});

test('a same-sector player relocation re-seeds presentation instead of vanishing', () => {
  // world.relocatePlayerInSector writes pos and prevPos together; the per-tick transform gate
  // therefore never publishes the teleport. The relocation event must rebuild the mirror, the same
  // re-seed a sector entry gets, or the hull and camera stay at the old spot until the pilot moves.
  const state = createGameState(33333);
  const bus = createBus();
  const presentationJournal = createPresentationJournal(16);
  const helpers = {};
  core.init({ state, bus, helpers, presentationJournal });

  try {
    const player = helpers.spawnEntity({
      type: 'ship', isPlayer: true, pos: { x: 0, z: 0 }, ttl: Infinity, data: {},
    });
    state.playerId = player.id;
    core.preStep(LOOP_FIXED_DT, state);
    core.lifetimeSweep(LOOP_FIXED_DT, state);
    const afterSettle = presentationJournal.getWriteSequence();

    // The relocation seam's exact write: pos and prevPos both land on the new spot.
    player.pos.x = 1680; player.pos.z = -920;
    player.prevPos.x = 1680; player.prevPos.z = -920;
    core.preStep(LOOP_FIXED_DT, state);
    core.lifetimeSweep(LOOP_FIXED_DT, state);
    assert.equal(presentationJournal.getWriteSequence(), afterSettle,
      'precondition: the transform gate cannot see a pos+prevPos teleport');

    bus.emit('world:playerRelocated', { sectorId: 'sector_helios_prime', pos: { x: 1680, z: -920 } });
    assert.equal(presentationJournal.needsRebuild(), true);
    assert.equal(presentationJournal.getDiagnostics().rebuildReason, 'player-relocated');
  } finally {
    core.destroy();
  }
});

test('an approaching pilot gets both corvette meshes as soon as their solid bodies appear', async t => {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  const { POINTER_FIND } = await import('../src/data/pointerFind.js');
  const sim = await createSimTestHost({ seed: 73311, boot: { kind: 'adventure' } });
  t.after(() => sim.dispose());
  // The opening rebuild includes all existing scenery. Trigger the encounter
  // after it has settled so a full resend cannot mask a missing life record.
  for (let i = 0; i < 12; i++) await sim.send(4);
  const { state } = sim;
  const ship = state.entities.get(state.playerId);
  const find = sim.registry.get('pointerBond');
  Object.assign(ship.pos, POINTER_FIND.center, { x: POINTER_FIND.center.x - 500 });
  find.update(1 / 60, state);
  const reply = await sim.send(0);
  assert.equal(reply.journalFullRebuild, false);
  const parts = POINTER_FIND.hull.map(half => {
    const info = reply.spawnInfos.find(row => row.data?.placeId === half.placeId
      && row.x === half.pos.x && row.z === half.pos.z);
    assert.ok(info?.dressingResident && info.fixedBody, half.placeId);
    assert.ok(info.dressingSourceIdentity > 0);
    const body = state.world.dressing.byId.get(info.entityId);
    assert.equal(body.collides, true);
    assert.equal(body.radius, half.radius);
    return body;
  });
  const journal = sim.registry.get('core').presentationJournal;
  const [bow, stern] = parts;
  assert.ok(parts.every(row => journal.getActiveGenerationFor(row) > 0));
  assert.equal(dropDressingRow(state, bow.id), true);
  assert.equal(journal.getActiveGenerationFor(bow), 0);
  assert.ok(journal.getActiveGenerationFor(stern) > 0);
  assert.equal(dropDressingSector(state, POINTER_FIND.sectorId, row => row !== stern), 1);
  assert.equal(journal.getActiveGenerationFor(stern), 0);
  const retire = await sim.send(0);
  assert.equal(retire.journalFullRebuild, false);
  assert.equal(retire.journalEnd - reply.journalEnd, 2);
});

test('retiring a dormant dressing twin cannot retire the restored actor that owns its id', () => {
  const state = createGameState(123);
  const journal = createPresentationJournal(8);
  core.init({ state, bus: createBus(), helpers: {}, presentationJournal: journal });
  try {
    const prop = insertDressingRow(state, { pos: { x: 100, z: 50 }, radius: 10 });
    const actor = { id: prop.id, type: 'ship', pos: { x: 1, z: 1 }, alive: true };
    journal.requestRebuild('restore');
    assert.ok(journal.rebuildFrom([actor, prop], state.tick));
    const before = journal.getActiveGenerationFor(actor);
    assert.ok(before > 0);
    assert.equal(dropDressingRow(state, prop.id), true);
    assert.equal(journal.getActiveGenerationFor(actor), before);
    assert.equal(journal.needsRebuild(), false);
  } finally { core.destroy(); journal.close(); }
});

test('core detaches every journal producer before terminal close', () => {
  const state = createGameState(54321);
  const bus = createBus();
  const presentationJournal = createPresentationJournal(8);
  const helpers = {};
  core.init({ state, bus, helpers, presentationJournal });

  const ship = helpers.spawnEntity({
    type: 'ship',
    pos: { x: 0, z: 0 },
    ttl: Infinity,
    data: {},
  });
  core.destroy();
  presentationJournal.close();

  assert.doesNotThrow(() => insertDressingRow(state, { pos: ship.pos }));
  assert.doesNotThrow(() => bus.emit('ship:appearanceChanged', { id: ship.id }));
  assert.doesNotThrow(() => bus.emit('game:new', {}));
  assert.equal(presentationJournal.getDiagnostics().closed, true);
  assert.equal(presentationJournal.getDiagnostics().pending, 0);
  assert.throws(
    () => presentationJournal.recordVisual(state.tick, ship),
    /PresentationJournal is closed/,
    'direct late publication must fail even after producer detachment',
  );
});

test('suppressed transforms skip per-mover publication while spawn, visual and destroy continue', () => {
  const state = createGameState(44444);
  const bus = createBus();
  let suppressed = true;
  const presentationJournal = createPresentationJournal(32, {
    suppressTransforms: () => suppressed,
  });
  let transformCalls = 0;
  const recordTransform = presentationJournal.recordTransformIfChanged;
  presentationJournal.recordTransformIfChanged = function (tick, entity) {
    transformCalls++;
    return recordTransform.call(this, tick, entity);
  };
  const helpers = {};
  core.init({ state, bus, helpers, presentationJournal });

  try {
    const moverA = helpers.spawnEntity({
      type: 'ship', pos: { x: 0, z: 0 }, ttl: Infinity, data: {},
    });
    const moverB = helpers.spawnEntity({
      type: 'ship', pos: { x: 20, z: 0 }, ttl: Infinity, data: {},
    });
    const doomed = helpers.spawnEntity({
      type: 'ship', pos: { x: -20, z: 0 }, ttl: Infinity, data: {},
    });
    assert.deepEqual(
      [1, 2, 3].map((sequence) => recordAt(presentationJournal, sequence).kind),
      [
        PRESENTATION_JOURNAL_KINDS.SPAWN,
        PRESENTATION_JOURNAL_KINDS.SPAWN,
        PRESENTATION_JOURNAL_KINDS.SPAWN,
      ],
    );
    assert.equal(presentationJournal.wantsTransformRecords(), false);

    core.preStep(LOOP_FIXED_DT, state);
    moverA.pos.x = 14;
    moverA.rot = 0.5;
    moverB.pos.x = 34;
    moverB.rot = -0.25;
    markDirty(state, moverA.id, DIRTY.POSE);
    markDirty(state, moverB.id, DIRTY.POSE);
    bus.emit('ship:appearanceChanged', { id: moverA.id });
    doomed.alive = false;
    core.lifetimeSweep(LOOP_FIXED_DT, state);

    assert.equal(transformCalls, 0,
      'suppressed lifetime sweep must not invoke recordTransformIfChanged per mover');
    assert.deepEqual(
      [4, 5].map((sequence) => recordAt(presentationJournal, sequence).kind),
      [PRESENTATION_JOURNAL_KINDS.VISUAL, PRESENTATION_JOURNAL_KINDS.DESTROY],
    );
    assert.equal(presentationJournal.getWriteSequence(), 5);
    assert.equal(state.entities.has(doomed.id), false);
    assert.equal(state.entities.has(moverA.id), true);
    assert.equal(state.entities.has(moverB.id), true);

    suppressed = false;
    assert.equal(presentationJournal.wantsTransformRecords(), true);
    core.preStep(LOOP_FIXED_DT, state);
    moverA.pos.x = 28;
    moverA.rot = 0.75;
    moverB.pos.x = 18;
    moverB.pos.z = -6;
    markDirty(state, moverA.id, DIRTY.POSE);
    markDirty(state, moverB.id, DIRTY.POSE);
    core.lifetimeSweep(LOOP_FIXED_DT, state);

    assert.equal(transformCalls, 2, 'resumed sweep publishes each moved entity once');
    const transforms = new Map();
    for (let sequence = 6; sequence <= presentationJournal.getWriteSequence(); sequence++) {
      const record = recordAt(presentationJournal, sequence);
      assert.equal(record.kind, PRESENTATION_JOURNAL_KINDS.TRANSFORM);
      transforms.set(record.entityId, record);
    }
    assert.equal(transforms.size, 2);
    assert.equal(transforms.get(moverA.id).x, 28);
    assert.equal(transforms.get(moverA.id).rot, 0.75);
    assert.equal(transforms.get(moverA.id).tick, 2);
    assert.equal(transforms.get(moverB.id).x, 18);
    assert.equal(transforms.get(moverB.id).z, -6);
    assert.equal(transforms.get(moverB.id).tick, 2);
  } finally {
    core.destroy();
  }
});
