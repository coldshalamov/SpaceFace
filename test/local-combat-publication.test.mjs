// Combat publication on the shipping worker route (recreated after
// 556c85f22a3 deleted the main-lane original). Mapping from the parent file's
// two cases:
// - Parent case 1 ("presents only native-committed packets and retires their
//   world ownership"): its worker-route equivalents are pinned below — an
//   keepalive ticks publish no new gameplay commit, and a Continue admission
//   blocks explicit worker steps (a bad tick holding the last good picture is
//   pinned on the table in combat-table-route). Dropped, with no worker-host equivalent: combatActors /
//   combatLine ownership retirement on admission-generation change and
//   presentCombatOnDrawnClock (main-lane read-model ownership in
//   simLaneMain.js; the worker host owns no render actors), and the
//   physics._nativeRestoreDeferred deferral (createSimulationRunner's
//   main-lane restore path only).
// - Parent case 2 ("discards a mutated step without a native receipt and
//   locks save"): dropped. Its mechanism was createSimulationRunner's
//   stepOnce native-receipt check on the retired main lane; the worker's
//   authority-fault quarantine equivalent is covered by
//   test/worker-authority-fault-storage.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
async function bootCombatHost(onFlightCommit, { bridgeAll = false, onRestorePicture } = {}) {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  return createSimTestHost({
    seed: 47,
    hostOptions: {
      onFlightCommit,
      // Staging a restored picture happens inside a real save restore; this
      // host only needs the callback present for the gate to arm (the gate
      // unit behaviour itself is pinned in continue-picture-admission).
      onRestorePicture: onRestorePicture
        ?? ((_state, identity) => ({ ...identity, epoch: 2, packetSequence: 1 })),
    },
    initExtra: { combatDrawTransport: true, ...(bridgeAll ? { bridgeAll: true } : {}) },
  });
}

test('worker keepalive steps publish their input snapshot but advance no gameplay commit', async () => {
  const commits = [];
  const host = await bootCombatHost((_state, watermarks) => commits.push({ ...watermarks }));
  try {
    const gameplay = await host.send(1);
    assert.equal(gameplay.stepsExecuted, 1);
    assert.ok(commits.length >= 1, 'a gameplay step publishes a flight commit');
    const gameplayCommit = commits.at(-1).gameplay;
    assert.ok(gameplayCommit >= 1, 'the gameplay step advanced the gameplay commit');

    host.state.ui.docked = true;
    const before = host.state.tick;
    const keepalive = await host.send(1);
    assert.equal(keepalive.stepsExecuted, 1, 'a docked step is still consumed as a step');
    assert.equal(host.state.tick, before + 1);
    assert.equal(keepalive.inputPublishes.length, 1, 'the keepalive step still publishes its input snapshot');
    assert.equal(commits.at(-1).gameplay, gameplayCommit,
      'keepalive ticks never publish a new gameplay packet');
  } finally { host.dispose(); }
});

test('a failed rebuild withholds the flight picture until a successful retry', async () => {
  const published = [];
  const host = await bootCombatHost((_state, commits) => { published.push({ ...commits }); return published.length; });
  try {
    const journal = host.host.journal;
    const rebuild = journal.rebuildFrom;
    const liveStep = host.host.liveStep;
    const beforeDiag = liveStep.diagnostics();
    const beforeWrite = journal.getWriteSequence();
    journal.requestRebuild('test-recovery');
    journal.rebuildFrom = () => rebuild(null, 0);
    for (let i = 0; i < 2; i++) {
      const held = await host.send(1);
      assert.equal(held.stepsExecuted, 1);
      assert.equal(held.journalStart, held.journalEnd, 'a held turn ships an empty range');
      assert.equal(held.journalFullRebuild, false);
      assert.equal(held.journalValid, false);
      assert.equal(held.pack?.count ?? 0, 0);
      assert.equal(published.length, 0, `held step ${i + 1} publishes no picture`);
      assert.equal(journal.getWriteSequence(), beforeWrite, 'held steps append no journal records');
    }
    assert.equal(journal.needsRebuild(), true);
    assert.equal(journal.getWriteSequence(), beforeWrite);
    const heldDiag = liveStep.diagnostics();
    assert.equal(heldDiag.gameplay, beforeDiag.gameplay + 2, 'the world still steps while the picture is held');
    assert.equal(heldDiag.publication, beforeDiag.publication, 'held builds publish no committed picture');
    assert.equal(heldDiag.publicationFailures, beforeDiag.publicationFailures, 'holding is not a failed publish');
    journal.rebuildFrom = rebuild;
    const recovered = await host.send(0);
    assert.equal(recovered.stepsExecuted, 0);
    assert.equal(recovered.journalFullRebuild, true);
    assert.equal(recovered.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(recovered.journalStart, journal.getLastRebuildStart());
    assert.equal(recovered.journalEnd, journal.getWriteSequence());
    assert.ok(recovered.journalStart < recovered.journalEnd);
    assert.equal(recovered.pack?.start, recovered.journalStart);
    assert.equal(recovered.pack?.end, recovered.journalEnd);
    assert.equal(journal.hasRange(recovered.journalStart, recovered.journalEnd), true);
    assert.equal(published.length, 1, 'recovery publishes exactly one usable picture');
    assert.equal(published[0].gameplay, beforeDiag.gameplay + 2, 'the recovered picture is the last held commit');
    const recoveredDiag = liveStep.diagnostics();
    assert.equal(recoveredDiag.publication, beforeDiag.publication + 1);
    assert.equal(recoveredDiag.publicationFailures, beforeDiag.publicationFailures);
  } finally { host.dispose(); }
});

test('a roster that can never be rebuilt ends the lane after a second instead of leaving the page blind', async () => {
  const host = await bootCombatHost(() => 1);
  try {
    const journal = host.host.journal;
    const rebuild = journal.rebuildFrom;
    journal.requestRebuild('test-dead-feed');
    journal.rebuildFrom = () => rebuild(null, 0);
    for (let i = 0; i < 59; i++) await host.send(1);
    assert.equal(host.host.authorityFault, null);
    await assert.rejects(async () => host.send(1), /No picture reached the page for 60 steps/);
    assert.ok(host.host.authorityFault, 'the ordinary lane fault path takes over from here');
  } finally { host.dispose(); }
});

test('Continue restore rebuilds the journal before staging the restored table picture', async () => {
  let restored = null;
  const host = await bootCombatHost(() => 1, {
    bridgeAll: true,
    onRestorePicture: (state, identity, journal) => {
      restored = {
        pending: journal.needsRebuild(),
        generation: journal.getActiveGeneration(state.playerId),
        rebuildGeneration: journal.getRebuildGeneration(),
      };
      return { ...identity, epoch: 9, packetSequence: 1, tableEpoch: 9, tablePublish: 1 };
    },
  });
  try {
    const save = host.registry.get('save');
    save._restoreSequence = 0;
    save.load = async (slot) => {
      save._restoreSequence = 1;
      host.bus.emit('save:loaded', { slot });
      host.bus.emit('save:restoreCommitted', { slot, restoredMotion: { tick: host.state.tick } });
      return true;
    };
    host.onDirective = (directive) => { directive.admissionGeneration = 7; };
    try {
      const reply = await host.send(0, {
        kind: 'rpc', id: 'continue-restore', op: 'saveLoad',
        args: { slot: 'latest', continueAdmission: 7 },
      });
      assert.ok(restored, 'the restore picture callback ran');
      assert.equal(restored.pending, false, 'the restored picture stages after the rebuild');
      assert.ok(restored.generation > 0, 'the restored player carries its rebuilt journal generation');
      assert.ok(restored.rebuildGeneration > 0);
      assert.equal(reply.journalFullRebuild, true);
      assert.equal(reply.journalValid, true);
      assert.ok(reply.journalStart < reply.journalEnd);
      assert.equal(reply.journalEnd, host.host.journal.getWriteSequence());
      assert.equal(reply.pack?.start, reply.journalStart);
      assert.equal(reply.pack?.end, reply.journalEnd);
      const rebuildsAfterRestore = host.host.journalRebuildCount;
      const emitsBeforeFlight = host.host.gameStartedEmits;
      const flight = await host.send(0, { kind: 'mode', mode: 'flight' });
      assert.equal(flight.journalFullRebuild, false, 'Continue flight adds no boot game:started rebuild');
      assert.equal(host.host.journalRebuildCount, rebuildsAfterRestore,
        'Continue does not force a clean journal to rebuild on flight');
      assert.equal(host.host.gameStartedEmits, emitsBeforeFlight,
        'Continue consumes no boot game:started receipt');
    } finally { host.onDirective = null; }
  } finally { host.dispose(); }
});

test('Continue reports a failed roster rebuild without staging a mismatched picture', async () => {
  let pictures = 0;
  const host = await bootCombatHost(() => 1, { bridgeAll: true, onRestorePicture: () => ++pictures });
  try {
    const journal = host.host.journal;
    const rebuild = journal.rebuildFrom;
    journal.rebuildFrom = () => rebuild(null, 0);
    const save = host.registry.get('save');
    save._restoreSequence = 0;
    save.load = async slot => {
      save._restoreSequence++;
      host.bus.emit('save:loaded', { slot });
      host.bus.emit('save:restoreCommitted', { slot, restoredMotion: { tick: host.state.tick } });
      return true;
    };
    host.onDirective = directive => { directive.admissionGeneration = 7; };
    const failed = await host.send(0, { kind: 'rpc', id: 'failure', op: 'saveLoad',
      args: { slot: 'latest', continueAdmission: 7 } });
    assert.equal(pictures, 0);
    const errorReceipt = failed.events.find((event) => event.t === 'save:error'
      && event.p?.reason === 'restore_roster_failed');
    assert.ok(errorReceipt, 'Continue settles through the restore error receipt');
    assert.equal(errorReceipt.p.continueAdmission, 7);
    assert.equal(failed.journalFullRebuild, false);
    assert.equal(failed.journalValid, false);
    assert.equal(failed.journalStart, failed.journalEnd);
    assert.equal(failed.pack?.count ?? 0, 0);
    assert.equal(host.lane.inspectContinueAdmission({ admission: 7 }, 7), 'restore-failed');
    journal.rebuildFrom = rebuild;
    host.onDirective = directive => { directive.admissionGeneration = 8; };
    const retry = await host.send(0, { kind: 'rpc', id: 'retry', op: 'saveLoad',
      args: { slot: 'latest', continueAdmission: 8 } });
    assert.equal(pictures, 1, 'retry publishes the recovered roster');
    assert.equal(retry.journalFullRebuild, true);
    assert.equal(retry.journalValid, true);
    assert.ok(retry.journalStart < retry.journalEnd);
    assert.equal(retry.journalEnd, journal.getWriteSequence());
    assert.equal(retry.pack?.start, retry.journalStart);
    assert.equal(retry.pack?.end, retry.journalEnd);
  } finally { host.dispose(); }
});

test('an unpaired new-game prelude releases its deferred rebuild on an idle turn', async () => {
  const host = await bootCombatHost(() => {});
  try {
    const before = host.host.journalRebuildCount;
    const beforeWrite = host.host.journal.getWriteSequence();
    const prelude = await host.send(0,
      { kind: 'spawn', token: 'prelude-write', spec: { type: 'asteroid', pos: { x: 20, z: 10 } } },
      { kind: 'busEmit', emit: 'game:new', payload: { seed: 47 } });
    assert.ok(host.host.journal.getWriteSequence() > beforeWrite,
      'the batch wrote a journal record before game:new');
    assert.equal(prelude.journalFullRebuild, false);
    assert.equal(prelude.pack?.count ?? 0, 0, 'the held prelude cannot ship a cleared range');
    assert.equal(prelude.journalValid, false);
    assert.equal(host.host.journal.needsRebuild(), true, 'the prelude holds its rebuild for the boot');
    assert.equal(host.host.journalRebuildCount, before, 'the prelude does not rebuild yet');
    await host.send(0);
    assert.equal(host.host.journal.needsRebuild(), false, 'the idle turn releases the deferred rebuild');
    assert.equal(host.host.journalRebuildCount, before + 1, 'the fallback rebuilds once');
  } finally { host.dispose(); }
});

test('worker Continue admission blocks explicit steps until a superseding boot', async () => {
  const host = await bootCombatHost(() => {});
  try {
    assert.equal(host.lane.continueAdmissionHeld(), false);
    const tickBefore = host.state.tick;
    // The production directive carries the draw admission it was issued
    // under; mirror it onto the hand-stepped directive the same way the
    // sim test host's onDirective hook is used in its other suites.
    host.onDirective = (directive) => { directive.admissionGeneration = 7; };
    try {
      await host.send(0, { kind: 'busEmit', emit: 'game:load', payload: { slot: 'latest', continueAdmission: 7 } });
    } finally { host.onDirective = null; }
    assert.equal(host.lane.continueAdmissionHeld(), true, 'game:load with a Continue admission arms the gate');
    assert.equal(host.lane.inspectContinueAdmission({ admission: 7 }, 7), 'picture-not-staged');

    const blocked = await host.send(1);
    assert.equal(blocked.stepsExecuted, 0, 'explicit steps are blocked while the admission is held');
    assert.equal(host.state.tick, tickBefore, 'a blocked step does not advance the tick');

    const reboot = await host.send(0,
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'combat-publication-reboot', op: 'newGameBoot', args: { opts: { seed: 47 } } });
    const ack = reboot.rpcAcks.find((row) => row.id === 'combat-publication-reboot');
    assert.equal(ack.result.ok, true, 'the superseding boot completes');
    assert.equal(host.lane.continueAdmissionHeld(), false, 'a superseding transition cannot inherit the hold');
    await host.send(0, { kind: 'mode', mode: 'flight' });
    const resumed = await host.send(1);
    assert.equal(resumed.stepsExecuted, 1, 'steps run again once the hold is superseded');
  } finally { host.dispose(); }
});

test('a cancelled new-game launch releases its held prelude and a later game:started or new launch is not suppressed', async () => {
  const host = await bootCombatHost(() => {});
  try {
    const h = host.host;
    const journal = h.journal;
    for (const cancelEvent of ['game:exitToMenu', 'game:startFailed']) {
      const before = {
        rebuilds: h.journalRebuildCount,
        generation: journal.getRebuildGeneration(),
        write: journal.getWriteSequence(),
        startedReasons: h.rebuildReasons['game-started'] || 0,
      };
      const prelude = await host.send(0,
        { kind: 'spawn', token: `prelude-${cancelEvent}`, spec: { type: 'asteroid', pos: { x: 20, z: 10 } } },
        { kind: 'busEmit', emit: 'game:new', payload: { seed: 47 } });
      assert.ok(journal.getWriteSequence() > before.write, 'the prelude batch wrote a journal record');
      assert.equal(prelude.journalFullRebuild, false);
      assert.equal(prelude.journalValid, false);
      assert.equal(prelude.journalStart, prelude.journalEnd);
      assert.equal(prelude.pack?.count ?? 0, 0, 'the held prelude ships an empty range');
      assert.equal(journal.needsRebuild(), true);
      assert.equal(journal.getRebuildReason(), 'game-new');
      assert.equal(h.journalRebuildCount, before.rebuilds, 'the prelude waits for the boot');
      const cancelled = await host.send(0,
        { kind: 'busEmit', emit: cancelEvent, payload: { source: 'test' } });
      assert.equal(cancelled.journalFullRebuild, true, `${cancelEvent} releases the held prelude`);
      assert.equal(cancelled.journalValid, true);
      assert.equal(journal.needsRebuild(), false);
      assert.equal(journal.getRebuildReason(), null);
      assert.equal(journal.getRebuildGeneration(), before.generation + 1);
      assert.equal(h.journalRebuildCount, before.rebuilds + 1, `${cancelEvent} rebuilds once`);
      assert.equal(cancelled.journalStart, journal.getLastRebuildStart());
      assert.equal(cancelled.journalEnd, journal.getWriteSequence());
      assert.ok(cancelled.journalStart < cancelled.journalEnd);
      assert.equal(cancelled.pack?.start, cancelled.journalStart);
      assert.equal(cancelled.pack?.end, cancelled.journalEnd);
      assert.equal(journal.hasRange(cancelled.journalStart, cancelled.journalEnd), true);

      const started = await host.send(0, { kind: 'busEmit', emit: 'game:started', payload: {} });
      assert.equal(started.journalFullRebuild, true, 'a later game:started owns its own rebuild');
      assert.equal(started.journalValid, true);
      assert.equal(h.journalRebuildCount, before.rebuilds + 2);
      assert.equal(h.rebuildReasons['game-started'] || 0, before.startedReasons + 1);
      assert.equal(started.journalStart, journal.getLastRebuildStart());
      assert.equal(started.journalEnd, journal.getWriteSequence());
      assert.ok(started.journalStart < started.journalEnd);
      assert.equal(started.pack?.start, started.journalStart);
      assert.equal(started.pack?.end, started.journalEnd);

      const emitsBefore = h.gameStartedEmits;
      const boot = await host.send(0,
        { kind: 'mode', mode: 'loading' },
        { kind: 'rpc', id: `cancelled-boot-${cancelEvent}`, op: 'newGameBoot', args: { opts: { seed: 47 } } });
      assert.equal(boot.journalFullRebuild, true, 'a new launch after cancellation builds its own roster');
      assert.equal(h.journalRebuildCount, before.rebuilds + 3);
      assert.equal(boot.journalStart, journal.getLastRebuildStart());
      assert.equal(boot.journalEnd, journal.getWriteSequence());
      assert.ok(boot.journalStart < boot.journalEnd);
      assert.equal(boot.pack?.start, boot.journalStart);
      assert.equal(boot.pack?.end, boot.journalEnd);
      const flight = await host.send(0, { kind: 'mode', mode: 'flight' });
      assert.equal(flight.journalFullRebuild, false, 'the new launch game:started adds no rebuild');
      assert.equal(h.journalRebuildCount, before.rebuilds + 3);
      assert.equal(h.gameStartedEmits, emitsBefore + 1);
      assert.equal(h.rebuildReasons['game-started'] || 0, before.startedReasons + 1,
        'the new launch suppresses only its own matching game:started');
    }
  } finally { host.dispose(); }
});

test('duplicate game:new preludes coalesce into one boot rebuild and the next launch suppresses its own game:started', async () => {
  const host = await bootCombatHost(() => {});
  try {
    const h = host.host;
    const journal = h.journal;
    const baseline = {
      rebuilds: h.journalRebuildCount,
      emits: h.gameStartedEmits,
      startedReasons: h.rebuildReasons['game-started'] || 0,
    };
    for (let i = 0; i < 2; i++) {
      const prelude = await host.send(0,
        { kind: 'busEmit', emit: 'game:new', payload: { seed: 47 } });
      assert.equal(prelude.journalFullRebuild, false);
      assert.equal(prelude.journalValid, false);
      assert.equal(prelude.journalStart, prelude.journalEnd);
      assert.equal(prelude.pack?.count ?? 0, 0);
      assert.equal(journal.needsRebuild(), true);
      assert.equal(journal.getRebuildReason(), 'game-new');
      assert.equal(h.journalRebuildCount, baseline.rebuilds, `prelude ${i + 1} waits for the boot`);
    }
    const boot = await host.send(0,
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'duplicate-prelude-boot', op: 'newGameBoot', args: { opts: { seed: 47 } } });
    assert.equal(boot.journalFullRebuild, true);
    assert.equal(boot.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(h.journalRebuildCount, baseline.rebuilds + 1, 'both preludes coalesce into one boot rebuild');
    assert.equal(boot.journalStart, journal.getLastRebuildStart());
    assert.equal(boot.journalEnd, journal.getWriteSequence());
    assert.ok(boot.journalStart < boot.journalEnd);
    assert.equal(boot.pack?.start, boot.journalStart);
    assert.equal(boot.pack?.end, boot.journalEnd);
    const flight = await host.send(0, { kind: 'mode', mode: 'flight' });
    assert.equal(flight.journalFullRebuild, false);
    assert.equal(h.journalRebuildCount, baseline.rebuilds + 1);
    assert.equal(h.gameStartedEmits, baseline.emits + 1);
    assert.equal(h.rebuildReasons['game-started'] || 0, baseline.startedReasons);

    const nextBoot = await host.send(0,
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'next-launch-boot', op: 'newGameBoot', args: { opts: { seed: 47 } } });
    assert.equal(nextBoot.journalFullRebuild, true);
    assert.equal(nextBoot.journalValid, true);
    assert.equal(h.journalRebuildCount, baseline.rebuilds + 2, 'the next launch rebuilds once');
    assert.equal(nextBoot.journalStart, journal.getLastRebuildStart());
    assert.equal(nextBoot.journalEnd, journal.getWriteSequence());
    assert.ok(nextBoot.journalStart < nextBoot.journalEnd);
    assert.equal(nextBoot.pack?.start, nextBoot.journalStart);
    assert.equal(nextBoot.pack?.end, nextBoot.journalEnd);
    const nextFlight = await host.send(0, { kind: 'mode', mode: 'flight' });
    assert.equal(nextFlight.journalFullRebuild, false, 'its own duplicate game:started adds no rebuild');
    assert.equal(h.journalRebuildCount, baseline.rebuilds + 2);
    assert.equal(h.gameStartedEmits, baseline.emits + 2);
    assert.equal(h.rebuildReasons['game-started'] || 0, baseline.startedReasons);
  } finally { host.dispose(); }
});

test('an unrelated rebuild after a successful boot makes game:started rebuild with the latest retained range', async () => {
  const host = await bootCombatHost(() => {});
  try {
    const h = host.host;
    const journal = h.journal;
    const baseline = {
      rebuilds: h.journalRebuildCount,
      emits: h.gameStartedEmits,
      startedReasons: h.rebuildReasons['game-started'] || 0,
    };
    const boot = await host.send(0,
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'unrelated-boot', op: 'newGameBoot', args: { opts: { seed: 47 } } });
    assert.equal(boot.journalFullRebuild, true);
    assert.equal(h.journalRebuildCount, baseline.rebuilds + 1);
    const bootGeneration = journal.getRebuildGeneration();
    const unrelated = await host.send(0,
      { kind: 'busEmit', emit: 'world:playerRelocated', payload: {} });
    assert.equal(unrelated.journalFullRebuild, true);
    assert.equal(journal.getRebuildGeneration(), bootGeneration + 1);
    assert.equal(h.journalRebuildCount, baseline.rebuilds + 2);
    assert.equal(h.rebuildReasons['player-relocated'], 1);
    const flight = await host.send(0, { kind: 'mode', mode: 'flight' });
    assert.equal(flight.journalFullRebuild, true, 'game:started does not suppress the unrelated rebuild');
    assert.equal(flight.journalValid, true);
    assert.equal(journal.getRebuildGeneration(), bootGeneration + 2);
    assert.equal(h.journalRebuildCount, baseline.rebuilds + 3, 'game:started rebuilds exactly once');
    assert.equal(h.rebuildReasons['game-started'] || 0, baseline.startedReasons + 1);
    assert.equal(h.gameStartedEmits, baseline.emits + 1);
    assert.equal(flight.journalStart, journal.getLastRebuildStart());
    assert.equal(flight.journalEnd, journal.getWriteSequence());
    assert.ok(flight.journalStart < flight.journalEnd);
    assert.equal(flight.pack?.start, flight.journalStart);
    assert.equal(flight.pack?.end, flight.journalEnd);
    assert.equal(journal.hasRange(flight.journalStart, flight.journalEnd), true);
  } finally { host.dispose(); }
});

test('Continue during a held new-game prelude stages the restore picture, clears the hold and keeps the latest range', async () => {
  let restored = null;
  const host = await bootCombatHost(() => 1, {
    bridgeAll: true,
    onRestorePicture: (state, identity, journal) => {
      const picture = { ...identity, epoch: 9, packetSequence: 1, tableEpoch: 9, tablePublish: 1 };
      restored = {
        pending: journal.needsRebuild(),
        reason: journal.getRebuildReason(),
        generation: journal.getActiveGeneration(state.playerId),
        rebuildGeneration: journal.getRebuildGeneration(),
        lastStart: journal.getLastRebuildStart(),
        picture,
      };
      return picture;
    },
  });
  try {
    const h = host.host;
    const journal = h.journal;
    const beforePrelude = {
      rebuilds: h.journalRebuildCount,
      write: journal.getWriteSequence(),
      generation: journal.getRebuildGeneration(),
    };
    const prelude = await host.send(0,
      { kind: 'spawn', token: 'continue-held-prelude', spec: { type: 'asteroid', pos: { x: 20, z: 10 } } },
      { kind: 'busEmit', emit: 'game:new', payload: { seed: 47 } });
    const preludeWrite = journal.getWriteSequence();
    assert.ok(preludeWrite > beforePrelude.write, 'the prelude wrote a journal record');
    assert.equal(prelude.journalFullRebuild, false);
    assert.equal(prelude.journalValid, false);
    assert.equal(prelude.pack?.count ?? 0, 0);
    assert.equal(journal.needsRebuild(), true);
    assert.equal(journal.getRebuildReason(), 'game-new');
    assert.equal(h.journalRebuildCount, beforePrelude.rebuilds, 'the prelude stays held');
    const save = host.registry.get('save');
    save._restoreSequence = 0;
    save.load = async slot => {
      save._restoreSequence = 1;
      host.bus.emit('save:loaded', { slot });
      host.bus.emit('save:restoreCommitted', { slot, restoredMotion: { tick: h.state.tick } });
      return true;
    };
    host.onDirective = directive => { directive.admissionGeneration = 7; };
    let reply;
    try {
      reply = await host.send(0, { kind: 'rpc', id: 'continue-held-prelude', op: 'saveLoad',
        args: { slot: 'latest', continueAdmission: 7 } });
    } finally { host.onDirective = null; }
    assert.ok(restored, 'the restore picture callback ran');
    assert.equal(restored.pending, false, 'the restore rebuild clears the pending journal before staging');
    assert.equal(restored.reason, null);
    assert.ok(restored.generation > 0);
    assert.equal(restored.rebuildGeneration, beforePrelude.generation + 1);
    assert.equal(restored.lastStart, preludeWrite, 'the restore rebuild starts at the held prelude write tail');
    assert.equal(journal.needsRebuild(), false, 'the prelude hold is cleared');
    assert.equal(journal.getRebuildReason(), null);
    assert.equal(h.journalRebuildCount, beforePrelude.rebuilds + 1, 'the restore rebuilds once, not the prelude');
    assert.equal(h.rebuildReasons['game-new'], undefined, 'the held prelude never rebuilt as game-new');
    assert.equal(h.rebuildReasons['save-loaded'], 1);
    assert.equal(host.lane.inspectContinueAdmission(restored.picture, 7), 'accepted', 'the restore picture is staged');
    assert.equal(reply.journalFullRebuild, true);
    assert.equal(reply.journalValid, true);
    assert.equal(reply.journalStart, journal.getLastRebuildStart());
    assert.equal(reply.journalEnd, journal.getWriteSequence());
    assert.ok(reply.journalStart < reply.journalEnd);
    assert.equal(reply.pack?.start, reply.journalStart);
    assert.equal(reply.pack?.end, reply.journalEnd);
    assert.equal(journal.hasRange(reply.journalStart, reply.journalEnd), true);
    const later = await host.send(0,
      { kind: 'busEmit', emit: 'world:playerRelocated', payload: {} });
    assert.equal(later.journalFullRebuild, true, 'the cleared hold no longer delays later rebuilds');
    assert.equal(later.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(h.journalRebuildCount, beforePrelude.rebuilds + 2);
    assert.equal(later.journalStart, journal.getLastRebuildStart());
    assert.equal(later.journalEnd, journal.getWriteSequence());
    assert.ok(later.journalStart < later.journalEnd);
    assert.equal(later.pack?.start, later.journalStart);
    assert.equal(later.pack?.end, later.journalEnd);
  } finally { host.dispose(); }
});
