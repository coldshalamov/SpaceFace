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
  let publishes = 0;
  const host = await bootCombatHost(() => ++publishes);
  try {
    const journal = host.host.journal;
    const rebuild = journal.rebuildFrom;
    journal.requestRebuild('test-recovery');
    journal.rebuildFrom = () => rebuild(null, 0);
    const before = publishes;
    const held = await host.send(1);
    assert.equal(held.stepsExecuted, 1);
    assert.equal(held.journalStart, held.journalEnd);
    assert.equal(publishes, before, 'no picture from uncommitted generations');
    journal.rebuildFrom = rebuild;
    const recovered = await host.send(1);
    assert.equal(recovered.journalFullRebuild, true);
    assert.equal(journal.needsRebuild(), false);
    assert.ok(publishes > before);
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
    await host.send(0, { kind: 'rpc', id: 'failure', op: 'saveLoad',
      args: { slot: 'latest', continueAdmission: 7 } });
    assert.equal(pictures, 0);
    assert.equal(host.lane.inspectContinueAdmission({ admission: 7 }, 7), 'restore-failed');
    journal.rebuildFrom = rebuild;
    host.onDirective = directive => { directive.admissionGeneration = 8; };
    await host.send(0, { kind: 'rpc', id: 'retry', op: 'saveLoad',
      args: { slot: 'latest', continueAdmission: 8 } });
    assert.equal(pictures, 1, 'retry publishes the recovered roster');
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
