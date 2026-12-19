// T11 (LIFE-W8): the current intent exclusively owns transition completion.
// Only the selected seed (New Game/Again) or save (Continue slot) reaches the host.
//
// Before-code counts (derived from the pre-fix sources):
// - New Game, Back while prepareRun pending, late resolve/reject: enterFlight 0,
//   later gates 0, progress frozen — already cold (a current() check follows
//   every await in runNewGameStartTransition, and the catch re-checks).
// - Supersede DURING a progress publish (a reportProgress listener that begins
//   exit-to-menu synchronously): the 'preparing-run' and 'entering-flight'
//   publishes were followed by an unconditional yieldForPresentation call, and
//   the gpu-resources detail publish by an unconditional
//   awaitSettledPackageAdmission call — each invoked once for an abandoned
//   attempt (counts 1/1/1 before, 0/0/0 after the added current checks).
// - Worker Continue, slot supersede by re-track: first tagged commit finalize
//   0, second 1 — already cold (generation match in take()).
// - Worker, late track(staleToken) after track(currentToken): pending became
//   the stale token, so an untagged commit finalized 1 (wrong save reaches
//   finalize) and the current slot's tagged commit finalized 0 (lost).
// - Worker, supersede by guard.begin() alone (pending token stale): untagged
//   commit finalized 1 before (hasPending conflated stale with none), 0 after.
// - Worker, take() for the pending generation while workerActive false:
//   returned null WITHOUT consuming, so a late tagged commit after the lane
//   returned finalized 1 before, 0 after (matching take always discharges).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { runNewGameStartTransition } from '../src/core/newGameStartTransition.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

// Live-shape New Game rig: real guard tokens, real transition, counting hosts.
function rigNewGame() {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  const counts = {
    prepare: 0, library: 0, visuals: 0, warmup: 0, gpu: 0, physics: 0,
    yield: 0, enter: 0, discard: 0, settled: 0, progress: [],
  };
  const options = {
    guard,
    token,
    prepareRun: () => { counts.prepare++; },
    waitForLibrary: () => { counts.library++; return true; },
    waitForVisuals: () => { counts.visuals++; return true; },
    waitForWarmup: () => { counts.warmup++; return true; },
    waitForGpuResources: () => { counts.gpu++; return true; },
    waitForPhysics: () => { counts.physics++; return true; },
    yieldForPresentation: () => { counts.yield++; },
    enterFlight: () => { counts.enter++; },
    discardRun: () => { counts.discard++; },
    reportProgress: (stage) => { counts.progress.push(stage); },
  };
  return { guard, token, counts, options, start: () => runNewGameStartTransition(options) };
}

// Live-shape worker Continue rig: real guard, real install, counting finalize.
function rigWorker() {
  const bus = createBus();
  const guard = createRunTransitionGuard();
  const ctl = { active: true };
  const finalized = [];
  const wc = installWorkerContinueTransition(bus, {
    workerActive: () => ctl.active,
    isCurrent: guard.isCurrent,
    finalize: (payload, token) => finalized.push({ payload, token }),
  });
  return { bus, guard, ctl, finalized, wc };
}

test('(i) New game then Back during prepare: late prepare resolve publishes nothing', async () => {
  const rig = rigNewGame();
  const prepare = deferred();
  rig.options.prepareRun = () => { rig.counts.prepare++; return prepare.promise; };

  const transition = rig.start();
  await settle();
  assert.equal(rig.counts.prepare, 1, 'prepare is outstanding when Back happens');

  // Back (main.js game:exitToMenu handler) begins a fresh generation.
  rig.guard.begin('exit-to-menu');
  const progressAtBack = rig.counts.progress.length;

  prepare.resolve(undefined);
  assert.deepEqual(await transition, { stale: true, enteredFlight: false });
  assert.equal(rig.counts.enter, 0, 'abandoned prepare must not publish flight');
  assert.equal(rig.counts.library, 0);
  assert.equal(rig.counts.visuals, 0);
  assert.equal(rig.counts.discard, 0);
  assert.equal(rig.counts.progress.length, progressAtBack, 'no progress after Back');
});

test('(i) supersede during a progress publish disconnects the next host gate', async () => {
  // 'preparing-run' publish -> Back inside the listener -> yield must not run.
  // Before: yield 1 (called for the abandoned attempt). After: 0.
  {
    const rig = rigNewGame();
    rig.options.reportProgress = (stage) => {
      rig.counts.progress.push(stage);
      rig.guard.begin('exit-to-menu');
    };
    assert.deepEqual(await rig.start(), { stale: true, enteredFlight: false });
    assert.equal(rig.counts.yield, 0);
    assert.equal(rig.counts.prepare, 0);
    assert.equal(rig.counts.enter, 0);
  }

  // gpu-resources detail publish -> Back inside the listener -> the settled
  // admission wait must not start. Before: settled 1. After: 0.
  {
    const rig = rigNewGame();
    rig.options.waitForGpuResources = () => { rig.counts.gpu++; return false; };
    rig.options.readPackageAdmission = () => ({
      status: 'pending', packageId: 'opening', reason: 'cooking',
    });
    rig.options.awaitSettledPackageAdmission = () => {
      rig.counts.settled++;
      return { status: 'accepted', ready: true, packageId: 'opening' };
    };
    rig.options.reportProgress = (stage) => {
      rig.counts.progress.push(stage);
      if (stage.id === 'gpu-resources' && stage.detail) rig.guard.begin('exit-to-menu');
    };
    assert.deepEqual(await rig.start(), { stale: true, enteredFlight: false });
    assert.equal(rig.counts.settled, 0);
    assert.equal(rig.counts.enter, 0);
  }

  // 'entering-flight' publish -> Back inside the listener -> the hand-off
  // yield must not run (only the entry yield happened). Before: yield 2.
  // After: 1, and enterFlight 0 either way.
  {
    const rig = rigNewGame();
    rig.options.reportProgress = (stage) => {
      rig.counts.progress.push(stage);
      if (stage.id === 'entering-flight') rig.guard.begin('exit-to-menu');
    };
    assert.deepEqual(await rig.start(), { stale: true, enteredFlight: false });
    assert.equal(rig.counts.yield, 1, 'entry yield only; hand-off yield disconnected');
    assert.equal(rig.counts.enter, 0);
  }
});

test('(ii) Continue superseded by another slot: first save never publishes, second exactly once', () => {
  const { bus, guard, finalized, wc } = rigWorker();
  const first = guard.begin('load');
  wc.track(first);
  const second = guard.begin('load');
  wc.track(second);

  bus.emit('save:restoreCommitted', { slot: 'slot-1', continueAdmission: first.generation });
  assert.deepEqual(finalized, [], 'superseded slot-1 commit must not reach finalize');

  const secondCommit = { slot: 'slot-2', continueAdmission: second.generation };
  bus.emit('save:restoreCommitted', secondCommit);
  bus.emit('save:restoreCommitted', secondCommit);
  assert.deepEqual(finalized, [{ payload: secondCommit, token: second }],
    'selected slot-2 publishes exactly once');
});

test('(ii) a stale track or a begin-only supersede cannot let an untagged save publish', () => {
  // Late track(T1) after track(T2): before, pending=T1 (stale) so the untagged
  // import finalized (1) and T2's tagged commit was lost (0). After: untagged
  // 0, T2 exactly 1.
  {
    const { bus, guard, finalized, wc } = rigWorker();
    const first = guard.begin('load');
    wc.track(first);
    const second = guard.begin('load');
    wc.track(second);
    wc.track(first); // late track from the abandoned slot-1 attempt

    bus.emit('save:restoreCommitted', { slot: 'imported', restoredMotion: { tick: 1 } });
    assert.deepEqual(finalized, [], 'untagged save must not publish over the current slot');

    bus.emit('save:restoreCommitted', { slot: 'slot-2', continueAdmission: second.generation });
    assert.equal(finalized.length, 1);
    assert.equal(finalized[0].payload.slot, 'slot-2');
    assert.equal(finalized[0].token, second);
  }

  // Supersede by begin() alone (slot switch before the new track lands):
  // before, hasPending() was false for the stale token and the untagged
  // slot-1 commit finalized (1). After: blocked (0) until the selected
  // slot's tagged commit publishes once.
  {
    const { bus, guard, finalized, wc } = rigWorker();
    const first = guard.begin('load');
    wc.track(first);
    const second = guard.begin('load');

    bus.emit('save:restoreCommitted', { slot: 'slot-1', restoredMotion: { tick: 1 } });
    assert.deepEqual(finalized, []);

    wc.track(second);
    bus.emit('save:restoreCommitted', { slot: 'slot-2', continueAdmission: second.generation });
    assert.equal(finalized.length, 1);
    assert.equal(finalized[0].payload.slot, 'slot-2');
  }
});

test('(ii) worker Continue Back (exitToMenu) disarms the pending save; the next Continue publishes', () => {
  const { bus, guard, finalized, wc } = rigWorker();
  const first = guard.begin('load');
  wc.track(first);
  bus.emit('game:exitToMenu');
  bus.emit('save:restoreCommitted', { slot: 'slot-1', continueAdmission: first.generation });
  assert.deepEqual(finalized, []);

  const second = guard.begin('load');
  wc.track(second);
  bus.emit('save:restoreCommitted', { slot: 'slot-2', continueAdmission: second.generation });
  assert.equal(finalized.length, 1);
  assert.equal(finalized[0].token, second);
});

test('(iii) Again during outstanding prepare: first attempt abandoned, second publishes', async () => {
  const rig = rigNewGame();
  const firstLibrary = deferred();
  const entered = [];
  let activeAttempt = 'first';

  rig.options.waitForLibrary = () => { rig.counts.library++; return firstLibrary.promise; };
  rig.options.enterFlight = () => { rig.counts.enter++; entered.push(activeAttempt); };

  const first = rig.start();
  await settle();
  assert.equal(rig.counts.prepare, 1);
  assert.equal(rig.counts.library, 1, 'first prepare is outstanding');

  // Again claims a fresh generation (main.js claimNewGame/begin on the press).
  const againToken = rig.guard.begin('again');
  rig.options.token = againToken;
  rig.options.waitForLibrary = () => { rig.counts.library++; return true; };
  activeAttempt = 'second';
  const second = rig.start();

  assert.deepEqual(await second, { stale: false, enteredFlight: true });

  firstLibrary.resolve(true);
  assert.deepEqual(await first, { stale: true, enteredFlight: false });
  assert.deepEqual(entered, ['second'], 'only the Again seed reaches flight');
  assert.equal(rig.counts.enter, 1);
  assert.equal(rig.counts.prepare, 2, 'each attempt prepared its own seed exactly once');
});

test('(iv) legitimate retry after failure publishes under a NEW token (New Game)', async () => {
  const rig = rigNewGame();
  rig.options.waitForLibrary = () => { rig.counts.library++; return false; };

  await assert.rejects(rig.start(), (error) => {
    assert.equal(error.code, 'AUTHORED_LIBRARY_UNAVAILABLE');
    assert.equal(error.stage, 'authored-library');
    assert.equal(error.retryable, true);
    return true;
  });
  assert.equal(rig.counts.discard, 1, 'current failed attempt discards its staged run');
  assert.equal(rig.counts.enter, 0);

  // Retry is a new intent: fresh token, same live transition.
  rig.options.token = rig.guard.begin('retry-new-game');
  rig.options.waitForLibrary = () => { rig.counts.library++; return true; };
  assert.deepEqual(await rig.start(), { stale: false, enteredFlight: true });
  assert.equal(rig.counts.enter, 1);
  assert.equal(rig.counts.discard, 1, 'retry success does not discard');
  assert.equal(rig.counts.prepare, 2);
});

test('(iv) worker take discharges its attempt; retry under a new token publishes exactly once', () => {
  const { bus, guard, ctl, finalized, wc } = rigWorker();

  // Normal failure path: take hands the current token to failRestore once and
  // discharges it, so the failed save's late commit cannot finalize.
  const first = guard.begin('load');
  wc.track(first);
  assert.equal(wc.take({ slot: 'quick', continueAdmission: first.generation }), first);
  bus.emit('save:restoreCommitted', { slot: 'quick', continueAdmission: first.generation });
  assert.deepEqual(finalized, []);

  // Inactive-worker path: before, take returned null without consuming and
  // the late commit finalized (1) once the lane returned. After: discharged.
  const second = guard.begin('load');
  wc.track(second);
  ctl.active = false;
  assert.equal(wc.take({ slot: 'quick', continueAdmission: second.generation }), null);
  ctl.active = true;
  bus.emit('save:restoreCommitted', { slot: 'quick', continueAdmission: second.generation });
  assert.deepEqual(finalized, [], 'discharged failed attempt must not publish late');

  // Legitimate retry: a NEW token attempt publishes normally, exactly once.
  const retry = guard.begin('load');
  wc.track(retry);
  const commit = { slot: 'quick', continueAdmission: retry.generation };
  bus.emit('save:restoreCommitted', commit);
  bus.emit('save:restoreCommitted', commit);
  assert.deepEqual(finalized, [{ payload: commit, token: retry }]);
});

test('(v) late REJECT of an abandoned prepare: no error publish, no unhandled rejection', async () => {
  const rig = rigNewGame();
  const prepare = deferred();
  rig.options.prepareRun = () => { rig.counts.prepare++; return prepare.promise; };

  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    const transition = rig.start();
    await settle();
    assert.equal(rig.counts.prepare, 1);

    rig.guard.begin('exit-to-menu');
    prepare.reject(new Error('late prepare exploded'));

    // The abandoned rejection lands in the transition catch, sees the token
    // is stale, and resolves stale instead of throwing/publishing an error.
    assert.deepEqual(await transition, { stale: true, enteredFlight: false });
    assert.equal(rig.counts.enter, 0);
    assert.equal(rig.counts.discard, 0, 'stale failure must not discard the successor run');
    assert.equal(rig.counts.library, 0);

    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, [], 'abandoned prepare rejection must be handled');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('(vi) normal-path parity: stage literals and gate order unchanged', async () => {
  const rig = rigNewGame();
  const timeline = [];
  rig.options.reportProgress = (stage) => { timeline.push(`progress:${stage.id}:${stage.progress}`); };
  rig.options.yieldForPresentation = () => { timeline.push('yield:presentation'); };
  rig.options.prepareRun = () => { timeline.push('prepare:player-world'); };
  rig.options.waitForLibrary = () => { timeline.push('wait:library'); return true; };
  rig.options.waitForVisuals = () => { timeline.push('wait:visuals'); return true; };
  rig.options.waitForWarmup = () => { timeline.push('wait:warmup'); return true; };
  rig.options.waitForGpuResources = () => { timeline.push('wait:gpu-resources'); return true; };
  rig.options.waitForPhysics = () => { timeline.push('wait:physics'); return true; };
  rig.options.enterFlight = () => { timeline.push('enter:flight'); };

  assert.deepEqual(await rig.start(), { stale: false, enteredFlight: true });
  assert.deepEqual(timeline, [
    'progress:preparing-run:0.08',
    'yield:presentation',
    'prepare:player-world',
    'progress:authored-library:0.25',
    'wait:library',
    'progress:authored-visuals:0.5',
    'wait:visuals',
    'progress:render-pipelines:0.78',
    'wait:warmup',
    'progress:gpu-resources:0.9',
    'wait:gpu-resources',
    'progress:physics-authority:0.94',
    'wait:physics',
    'progress:entering-flight:0.96',
    'yield:presentation',
    'enter:flight',
  ]);
});
