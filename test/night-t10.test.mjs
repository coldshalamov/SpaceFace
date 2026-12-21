import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import {
  createWorkerRestartSession, installGameStartRecovery,
} from '../src/core/gameStartRecovery.js';
import {
  SIM_WORKER_UNAVAILABLE_CODE, SIM_WORKER_UNAVAILABLE_TEXT, observeSimLaneReady,
} from '../src/core/simLaneLaunchWait.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { presentWorkerRestartFailure } from '../src/ui/bootStartupFailure.js';
import STORAGE_KEYS from '../src/save/storageKeys.json' with { type: 'json' };

const WORKER_RESTART_KEY = STORAGE_KEYS.ephemeralTabKeys.workerRestart;

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

// (i) Timeout (lane ready rejection) and success on adjacent turns: exactly
// one terminal, winner derived from the pre-fix code order — a promise keeps
// its first settlement, and an ok reply is judged against isClosed() when the
// handler runs, before any callback fires.
test('adjacent timeout and success settle an observe attempt exactly once', async () => {
  const d1 = Promise.withResolvers();
  const calls1 = [];
  let cancel1;
  cancel1 = observeSimLaneReady({
    readyPromise: d1.promise,
    onReady: (...args) => { calls1.push(['ready', args.length]); cancel1(); },
    onFail: (why) => calls1.push(['fail', why]),
  });
  d1.resolve({ ok: true });
  d1.reject(new Error('lane timeout')); // a promise keeps its first settlement
  await flush();
  cancel1();
  assert.deepEqual(calls1, [['ready', 0]], 'success wins once; re-entrant cancel adds no terminal');

  const d2 = Promise.withResolvers();
  const calls2 = [];
  observeSimLaneReady({
    readyPromise: d2.promise,
    onReady: () => calls2.push('ready'),
    onFail: (why) => calls2.push(why),
  });
  d2.reject(new Error('sim worker took too long to start'));
  d2.resolve({ ok: true });
  await flush();
  assert.deepEqual(calls2, ['failed'], 'timeout wins once when it settles first');

  const d3 = Promise.withResolvers();
  let closed = false;
  const calls3 = [];
  observeSimLaneReady({
    readyPromise: d3.promise,
    isClosed: () => closed,
    onReady: () => calls3.push('ready'),
    onFail: (why) => calls3.push(why),
  });
  d3.resolve({ ok: true });
  closed = true; // flipped before the handler turn runs
  await flush();
  assert.deepEqual(calls3, ['failed'], 'ok reply judged closed at handler time fails once');

  const d4 = Promise.withResolvers();
  const calls4 = [];
  observeSimLaneReady({
    readyPromise: d4.promise,
    isClosed: () => true,
    onReady: () => calls4.push('ready'),
    onFail: (why) => calls4.push(why),
  });
  assert.deepEqual(calls4, ['closed'], 'closed at subscribe fails synchronously, once');
  d4.resolve({ ok: true });
  await flush();
  assert.deepEqual(calls4, ['closed'], 'late success after closed adds no second terminal');
});

// (ii) Load failure and worker loss in the same turn converge on the recovery
// latch: the first terminal to latch wins, in either arrival order.
test('load failure and lane failure in one turn produce one latched terminal', async () => {
  { // load failure first: lane report suppressed, retry replays the load intent
    const bus = createBus();
    let replacements = 0;
    const dispose = installGameStartRecovery(bus, {
      retryStartingWorker() { replacements++; return true; },
    });
    const failures = [], loads = [];
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.on('game:load', (p) => loads.push(p));
    bus.emit('game:load', { slot: 'quick' });
    bus.emit('game:startFailed', { error: 'texture upload failed', stage: 'save-restore' });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    assert.equal(failures.length, 1, 'only the load failure the test emitted; recovery adds none');
    assert.equal(failures[0].error, 'texture upload failed', 'load failure keeps precedence');
    bus.emit('game:retryStart');
    // Derived before-semantics: the latched payload stays the load failure,
    // but the retry route keys on laneFailure presence, so it replaces first.
    assert.equal(replacements, 1, 'retry replaces the dead lane, then replays the load');
    assert.deepEqual(loads, [{ slot: 'quick' }, { slot: 'quick' }]);
    dispose();
  }
  { // lane failure first: one SIM_WORKER_UNAVAILABLE report, second lane loss silent
    const bus = createBus();
    let replacements = 0;
    const dispose = installGameStartRecovery(bus, {
      retryStartingWorker() { replacements++; return true; },
    });
    const failures = [], loads = [];
    bus.on('game:load', (p) => loads.push(p));
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:load', { slot: 'quick' });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    bus.emit('sim:laneFailed', { error: 'terminated again', site: 'worker-error' });
    assert.equal(failures.length, 1, 'exactly one recovery terminal for two lane losses');
    assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
    assert.equal(failures[0].stage, 'worker-error');
    assert.equal(failures[0].error, 'terminated', 'first lane loss keeps precedence');
    bus.emit('game:retryStart');
    assert.equal(replacements, 1, 'lane-failure retry replaces the worker once');
    assert.equal(loads.length, 2, 'replacement replays the original load intent');
    dispose();
  }
  { // fallback that both calls back and refuses still reports exactly once
    const bus = createBus();
    const boom = new Error('replacement exploded');
    const dispose = installGameStartRecovery(bus, {
      workerRestart: {
        restart(checkpoint, onReloadError) { onReloadError(boom); return false; },
      },
    });
    const failures = [];
    bus.on('game:new', () => {});
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
    failures.length = 0;
    bus.emit('game:retryStart');
    assert.equal(failures.length, 1, 'one terminal even when the fallback reports and refuses');
    assert.equal(failures[0].error, boom);
    assert.equal(failures[0].retryable, false);
    dispose();
  }
});

// (iii) Reset while the restart prompt/timer is pending: the reset owns the
// old attempt; its stale lane report and queued reload timer never fire into
// the successor, whose own timer stays the only one armed.
test('exit reset retires stale lane report and reload timer; successor owns one timer', async () => {
  const bus = createBus();
  const dispose = installGameStartRecovery(bus);
  const failures = [];
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('sim:laneFailed', { error: 'died before press', site: 'worker-error' });
  bus.emit('game:exitToMenu');
  bus.emit('game:new', { seed: 7 });
  await flush();
  assert.deepEqual(failures, [], 'stale lane death does not report against the new attempt');
  dispose();

  const tab = new Map(), timers = [];
  let reloads = 0;
  const errors = [];
  const view = {
    sessionStorage: {
      getItem: (k) => tab.get(k) ?? null,
      setItem: (k, v) => tab.set(k, v),
      removeItem: (k) => tab.delete(k),
    },
    location: { reload() { reloads++; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const session = createWorkerRestartSession(view);
  assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), true);
  assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), true);
  assert.equal(timers.length, 1, 'a second schedule while pending arms no second timer');
  session.cancelReload();
  assert.equal(session.restart({ load: { slot: 'manual-2' } }, (e) => errors.push(e)), true);
  assert.equal(timers.length, 2, 'successor schedule is the one live timer');
  timers[0]();
  assert.equal(reloads, 0, 'cancelled attempt timer cannot reload during its successor');
  assert.equal(session.reloading, true, 'stale timer does not clear the successor scheduling');
  timers[0]();
  assert.equal(reloads, 0, 'stale timer stays retired on a second fire');
  timers[1]();
  assert.equal(reloads, 1, 'successor timer reloads exactly once');
  assert.deepEqual(errors, []);
});

// (iv) Retry twice: one replacement launch per attempt turn, and an old
// rejection arriving after the retry is ready cannot fail the new attempt.
test('retry twice launches once per turn; old reject after ready-ready is inert', async () => {
  { // plain retry twice (card pattern)
    const bus = createBus();
    const dispose = installGameStartRecovery(bus);
    const launches = [];
    bus.on('game:new', (p) => launches.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('game:startFailed', { error: 'texture upload failed' });
    bus.emit('game:retryStart');
    bus.emit('game:retryStart');
    assert.equal(launches.length, 2, 'initial press plus exactly one replay');
    dispose();
  }
  { // worker-wait retry dispatched twice in one turn, then a later genuine retry
    const bus = createBus();
    let replacements = 0;
    const dispose = installGameStartRecovery(bus, {
      retryStartingWorker() { replacements++; return true; },
    });
    const launches = [];
    bus.on('game:new', (p) => launches.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('game:retryStart', { source: 'worker-wait' });
    bus.emit('game:retryStart', { source: 'worker-wait' });
    assert.equal(replacements, 1, 'same-turn double dispatch replaces once');
    assert.equal(launches.length, 2);
    await flush();
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    bus.emit('game:retryStart', { source: 'worker-wait' });
    assert.equal(replacements, 2, 'a later genuine retry owns a fresh replacement');
    assert.equal(launches.length, 3);
    dispose();
  }
  { // latch-first worker-wait double dispatch: the first retry consumes the
    // latched lane failure (no synthesis), its replay creates a fresh intent
    // with failure=null in the same turn. Pre-fix, pending was still false so
    // the second dispatch synthesised a second failure and relaunched
    // (replacements=2, launches=3); post-fix the consume arms the guard, so
    // the second dispatch synthesises nothing and returns on !failure.
    const bus = createBus();
    let replacements = 0;
    const dispose = installGameStartRecovery(bus, {
      retryStartingWorker() { replacements++; return true; },
    });
    const launches = [], failures = [];
    bus.on('game:new', (p) => launches.push(p));
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    assert.equal(failures.length, 1, 'lane loss latches exactly one failure before retry');
    bus.emit('game:retryStart', { source: 'worker-wait' });
    bus.emit('game:retryStart', { source: 'worker-wait' });
    assert.equal(replacements, 1, 'latch-first same-turn double dispatch replaces once, not twice');
    assert.equal(launches.length, 2, 'initial press plus exactly one replay');
    assert.equal(failures.length, 1, 'second dispatch synthesises no second failure');
    await flush();
    bus.emit('sim:laneFailed', { error: 'terminated again', site: 'worker-error' });
    bus.emit('game:retryStart', { source: 'worker-wait' });
    assert.equal(replacements, 2, 'later genuine latch-first retry still replaces after the guard clears');
    assert.equal(launches.length, 3);
    dispose();
  }
  { // successful retryWorker clear: replay remember() must queue no ghost
    // lane report, and the successor's own lane death must still latch.
    // Deleting the laneFailure=null clear in retryWorker retains the latch,
    // so the replay queues reportLaneFailure: a ghost SIM_WORKER_UNAVAILABLE
    // stamped with the successor generation latches on flush, and the next
    // genuine lane death is then suppressed by reportLaneFailure's guard.
    const bus = createBus();
    let generation = 0, replacements = 0;
    const dispose = installGameStartRecovery(bus, {
      currentGeneration: () => generation,
      retryStartingWorker() { replacements++; return true; },
    });
    const launches = [], failures = [];
    bus.on('game:new', (p) => { generation++; launches.push(p); });
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    assert.equal(failures.length, 1, 'lane loss latches exactly one failure before retry');
    assert.equal(failures[0].error, 'terminated');
    bus.emit('game:retryStart', { source: 'worker-wait' });
    assert.equal(replacements, 1, 'worker-wait retry replaces the dead lane once');
    assert.equal(launches.length, 2, 'replacement replays the original press');
    await flush();
    assert.equal(failures.length, 1, 'successful retryWorker clears laneFailure: replay queues no ghost report');
    bus.emit('sim:laneFailed', { error: 'successor terminated', site: 'worker-error' });
    await flush();
    assert.equal(failures.length, 2, 'successor genuine lane death latches exactly once');
    assert.equal(failures[1].error, 'successor terminated', 'successor death is the successor failure, not a ghost latch');
    assert.equal(failures[1].code, SIM_WORKER_UNAVAILABLE_CODE);
    dispose();
  }
  { // old-generation and generation-less rejects after retry entered flight
    const bus = createBus();
    let generation = 0, replacements = 0;
    const dispose = installGameStartRecovery(bus, {
      currentGeneration: () => generation,
      retryStartingWorker() { replacements++; return true; },
    });
    const launches = [];
    bus.on('game:new', () => { generation++; launches.push(generation); });
    bus.emit('game:new', { seed: 42 });
    bus.emit('game:startFailed', {
      code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died', transitionGeneration: 1,
    });
    bus.emit('game:retryStart');
    assert.deepEqual(launches, [1, 2]);
    bus.emit('game:startFailed', { error: 'old load', transitionGeneration: 1 });
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    bus.emit('game:startFailed', { error: 'ghost load' });
    bus.emit('game:retryStart');
    assert.deepEqual(launches, [1, 2], 'old rejects never replay a flight that entered');
    assert.equal(replacements, 1, 'no second worker replacement from ghost failures');
    dispose();
  }
  { // stamped-current post-entry failure latches and resumes once (retry spam inert)
    const bus = createBus();
    let generation = 0, resumes = 0;
    const dispose = installGameStartRecovery(bus, {
      currentGeneration: () => generation,
      retryPreparedRun() { resumes++; return true; },
    });
    bus.on('game:new', () => { generation++; });
    bus.emit('game:new', { seed: 42 });
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    bus.emit('game:startFailed', { error: 'ghost load' });
    bus.emit('game:retryStart');
    assert.equal(resumes, 0, 'unstamped post-entry ghost stays suppressed under live authority');
    bus.emit('game:startFailed', { error: 'frame never presented', transitionGeneration: generation });
    bus.emit('game:retryStart');
    assert.equal(resumes, 1, 'stamped-current post-entry failure latches and resumes via retryPreparedRun');
    bus.emit('game:retryStart');
    assert.equal(resumes, 1, 'second retry press is inert: failure was consumed');
    dispose();
  }
});

// (v) A superseded attempt's late timeout/reject arriving after the retry
// already succeeded produces no ghost failure on the successor.
test('old attempt late reject after retry success adds no ghost failure', async () => {
  const first = Promise.withResolvers();
  const firstCalls = [], secondCalls = [];
  const cancelFirst = observeSimLaneReady({
    readyPromise: first.promise,
    onReady: () => firstCalls.push('ready'),
    onFail: (why) => firstCalls.push(why),
  });
  cancelFirst(); // guard supersedes the first wait when the retry claims
  const second = Promise.withResolvers();
  observeSimLaneReady({
    readyPromise: second.promise,
    onReady: () => secondCalls.push('ready'),
    onFail: (why) => secondCalls.push(why),
  });
  second.resolve({ ok: true });
  await flush();
  first.reject(new Error('sim worker took too long to start'));
  await flush();
  assert.deepEqual(firstCalls, [], 'superseded attempt stays silent');
  assert.deepEqual(secondCalls, ['ready'], 'successor ready is the only terminal');
});

// (vi) Success parity: reason literals, payload shapes and no-timer timing
// are exactly the pre-convergence ones.
test('success parity: literals, payloads and timer-free timing unchanged', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const d = Promise.withResolvers();
  const calls = [];
  observeSimLaneReady({
    readyPromise: d.promise,
    onReady: (...args) => calls.push(['ready', args]),
    onFail: assert.fail,
  });
  t.mock.timers.tick(180_000);
  assert.deepEqual(calls, [], 'observe owns no timeout of its own');
  t.mock.timers.runAll();
  d.resolve({ ok: true });
  await flush();
  assert.deepEqual(calls, [['ready', []]], 'ready callback fires with no arguments');

  const failed = [];
  observeSimLaneReady({
    readyPromise: Promise.resolve({ ok: false }),
    onReady: assert.fail,
    onFail: (why) => failed.push(why),
  });
  await flush();
  assert.deepEqual(failed, ['failed']);
  assert.equal(SIM_WORKER_UNAVAILABLE_CODE, 'SIM_WORKER_UNAVAILABLE');
  assert.equal(SIM_WORKER_UNAVAILABLE_TEXT, 'The simulation stopped. Retry to load this flight again.');

  const bus = createBus();
  const dispose = installGameStartRecovery(bus);
  const launches = [], failures = [];
  bus.on('game:new', (p) => launches.push(p));
  bus.on('game:startFailed', (p) => failures.push(p));
  const options = { seed: 42, starter: 'miner', newGamePlus: { slot: 'auto' } };
  bus.emit('game:new', options);
  options.newGamePlus.slot = 'wrong';
  bus.emit('game:startFailed', { error: 'texture upload failed' });
  bus.emit('game:retryStart');
  assert.deepEqual(launches[1],
    { seed: 42, starter: 'miner', newGamePlus: { slot: 'auto' } },
    'retry replay carries the cloned original options');
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  failures.length = 0;
  bus.emit('sim:laneFailed', { error: 'died in flight', site: 'flight' });
  assert.equal(failures.length, 1, 'real in-flight lane death still reports');
  assert.equal(failures[0].text, 'The flight simulation stopped. Retry to reconnect or return to the menu.');
  assert.equal(failures[0].retryable, true);
  dispose();
});

// (vii) Round 2: clear() while a reload is pending must unwedge the session.
// Kills the variant where clear() bumps scheduleSeq without resetting
// reloading: the retired timer then mismatches seq and returns, reloading
// stays true forever, and the next restart() hits `if (reloading) return
// true` at line 184, arming no timer — neither reload nor the unavailable
// terminal ever arrives. Rig and semantics mirror block (iii) lines 154-181.
test('clear while reloading unwedges: successor restart schedules and reloads', async () => {
  const tab = new Map(), timers = [];
  let reloads = 0;
  const errors = [];
  const view = {
    sessionStorage: {
      getItem: (k) => tab.get(k) ?? null,
      setItem: (k, v) => tab.set(k, v),
      removeItem: (k) => tab.delete(k),
    },
    location: { reload() { reloads++; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const session = createWorkerRestartSession(view);
  assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), true);
  assert.equal(timers.length, 1, 'first restart arms one timer');
  assert.equal(session.reloading, true, 'first restart is reloading');
  session.clear();
  assert.equal(session.reloading, false, 'clear resets reloading so a successor can schedule');
  timers[0]();
  assert.equal(reloads, 0, 'stale first timer firing after clear does not reload');
  assert.equal(session.restart({ load: { slot: 'manual-2' } }, (e) => errors.push(e)), true);
  assert.equal(timers.length, 2, 'successor restart schedules a timer instead of wedging on reloading');
  timers[0]();
  assert.equal(reloads, 0, 'stale first timer stays retired during its successor');
  assert.equal(session.reloading, true, 'stale timer does not clear the successor scheduling');
  timers[1]();
  assert.equal(reloads, 1, 'successor timer reloads exactly once');
  assert.deepEqual(errors, []);
});

// (viii) D1 (frozen line 90): dropping `enteredFlight` from the stamp
// conjunct swallows a pre-entry unstamped failure under a live generation
// authority (main.js:686 sets admissionRunGeneration on claim; main.js:320
// wires it as currentGeneration). Correct: the failure latches pre-entry
// and Retry replays the load. Mutant: conjunct fires pre-entry, failure
// never latches, Retry is inert (loads stays 1).
test('pre-entry unstamped failure under live authority latches and replays on retry', () => {
  const bus = createBus();
  let generation = 0;
  const dispose = installGameStartRecovery(bus, {
    currentGeneration: () => generation,
  });
  const loads = [];
  bus.on('game:load', (p) => { generation++; loads.push(p); });
  bus.emit('game:load', { slot: 'quick' });
  assert.equal(generation, 1, 'claim set the live admission generation (main.js:686 pattern)');
  bus.emit('game:startFailed', { error: 'texture upload failed', stage: 'save-restore' });
  bus.emit('game:retryStart');
  assert.deepEqual(loads, [{ slot: 'quick' }, { slot: 'quick' }],
    'pre-entry unstamped failure latches (line 90 enteredFlight conjunct): retry replays the load; mutant swallows it and loads stays 1');
  dispose();
});

// (ix) D2 (frozen line 51): adding `laneFailure = null` to remember()
// (line 46) clears a lane death that preceded the press before its queued
// report runs. Correct: sim:laneFailed before any press (simLaneMain.js:1481
// {error, site} shape, no exit intervening) is stored, the press queues
// reportLaneFailure, the SIM terminal latches, and Retry replaces the lane
// then replays. Mutant: no report latches (failures 0 after flush) and
// Retry replaces/replays nothing.
test('lane death before press still keys replacement via queued report', async () => {
  const bus = createBus();
  let replacements = 0;
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { replacements++; return true; },
  });
  const failures = [], loads = [];
  bus.on('game:load', (p) => loads.push(p));
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('sim:laneFailed', { error: 'terminated before press', site: 'worker-error' });
  bus.emit('game:load', { slot: 'quick' });
  await flush();
  assert.equal(failures.length, 1, 'queued lane report latches after the press (remember line 51); mutant clearing laneFailure in remember reports nothing');
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].error, 'terminated before press');
  assert.equal(failures[0].stage, 'worker-error');
  bus.emit('game:retryStart');
  assert.equal(replacements, 1, 'pre-press laneFailure keys the replacement route on retry');
  assert.deepEqual(loads, [{ slot: 'quick' }, { slot: 'quick' }]);
  dispose();
});

// (x) D3 (frozen line 37): dropping `enteredFlight` from retryWorker()
// lets an in-flight lane death replay the original press on a replacement
// lane mid-flight. Correct: retryWorker returns false short-circuit
// (simulation.retry never called), Retry takes the checkpoint reload
// fallback (line 137 flightCheckpoint), and launches stays 1. Mutant:
// retryWorker returns true, replacements 1, launches 2, restarts 0.
test('in-flight lane death retry takes checkpoint fallback, never simulation.retry replay', () => {
  const bus = createBus();
  let generation = 0, replacements = 0;
  const restarts = [];
  const dispose = installGameStartRecovery(bus, {
    currentGeneration: () => generation,
    retryStartingWorker() { replacements++; return true; },
    flightCheckpoint: () => ({ load: { slot: 'quick' } }),
    workerRestart: {
      restart(checkpoint) { restarts.push(checkpoint); return true; },
    },
  });
  const launches = [];
  bus.on('game:new', (p) => { generation++; launches.push(p); });
  bus.emit('game:new', { seed: 42 });
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  bus.emit('sim:laneFailed', { error: 'died in flight', site: 'flight' });
  assert.equal(dispose.retryWorker(), false, 'retryWorker refuses mid-flight (line 37 enteredFlight guard); mutant returns true');
  assert.equal(replacements, 0, 'mid-flight retryWorker never calls simulation.retry (main.js:318 wiring)');
  bus.emit('game:retryStart');
  assert.equal(replacements, 0, 'in-flight Retry press never replays via a replacement lane');
  assert.equal(launches.length, 1, 'original press is not replayed mid-flight; mutant launches twice');
  assert.deepEqual(restarts, [{ load: { slot: 'quick' } }], 'checkpoint-reload fallback taken with the flight checkpoint (line 137); mutant restarts nothing');
  dispose();
});

// (xi) D4 (frozen lines 146-155): an exit handler that reads laneFailure
// after clearing it loses the fresh-document branch. Correct:
// hadLaneFailure captured at line 146 survives the line 150 clear, so
// Back to menu calls workerRestart.backToMenu() (line 154; the session
// reloads a fresh document, lines 245-249) and never plain clear().
// Mutant: reads the cleared laneFailure, falls to pending clear()
// (line 155), backToMenu 0 / clear 1, dead lane stays in the menu
// document. pending is truthy so the mutant else-branch is observable.
test('exit with latched laneFailure takes backToMenu fresh-document branch', () => {
  const bus = createBus();
  const calls = { backToMenu: 0, clear: 0, cancelReload: 0 };
  const dispose = installGameStartRecovery(bus, {
    workerRestart: {
      pending: { attempts: 1, checkpoint: { load: { slot: 'quick' } } },
      backToMenu() { calls.backToMenu++; },
      clear() { calls.clear++; },
      cancelReload() { calls.cancelReload++; },
    },
  });
  bus.emit('game:new', { seed: 42 });
  bus.emit('sim:laneFailed', { error: 'terminated', site: 'flight' });
  bus.emit('game:exitToMenu');
  assert.equal(calls.backToMenu, 1, 'hadLaneFailure captured before the clear (line 146) takes backToMenu (line 154); mutant reads cleared laneFailure and never calls it');
  assert.equal(calls.clear, 0, 'latched-lane exit never falls through to plain clear() (line 155); mutant clears once and leaves the dead lane in the menu document');
  assert.equal(calls.cancelReload, 1, 'exit always retires a queued reload first (line 153); mutant deleting it leaves the restart timer armed after Back (pinned end-to-end in (xxvii))');
  dispose();
});

// (xii) S1 (frozen line 79): dropping the `failure` latch clause lets a
// second startFailed overwrite the latched payload. Load-then-lane order
// is already pinned in (ii) by the report guard (line 54); the clause at
// line 79 is uniquely reachable when a second external startFailed
// arrives after the lane latch (lane death fails pending gates at
// main.js:812, the load catch then emits its own stamped failure via
// failGameStart, main.js:1666/1772). Correct: latched lane payload keeps
// precedence and the unavailable terminal carries its error/stage.
// Mutant: load payload overwrites, terminal carries
// texture upload failed / save-restore instead.
test('second startFailed after lane latch cannot overwrite latched payload', () => {
  const bus = createBus();
  let generation = 0;
  const dispose = installGameStartRecovery(bus, {
    currentGeneration: () => generation,
    retryStartingWorker() { return false; },
  });
  const failures = [];
  bus.on('game:load', () => { generation++; });
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:load', { slot: 'quick' });
  bus.emit('sim:laneFailed', { error: 'lane terminated', site: 'worker-error' });
  bus.emit('game:startFailed', {
    error: 'texture upload failed', stage: 'save-restore', transitionGeneration: generation,
  });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(failures.length, 1, 'refused replacement emits exactly one unavailable terminal');
  assert.equal(failures[0].error, 'lane terminated', 'latched lane payload keeps precedence (line 79 failure clause); mutant overwrites with the load error');
  assert.equal(failures[0].stage, 'worker-error', 'unavailable terminal carries the latched lane stage, not save-restore');
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].retryable, false);
  dispose();
});

// (xiii) S2 (frozen lines 48-49): dropping a remember() reset poisons
// the fresh attempt that abandons the old latch / flight. (a)
// failure=null: a superseding press clears the abandoned latch, so a
// lane death on the fresh attempt reports; mutant keeps the old failure
// and the report guard (line 54) suppresses the report entirely. (b)
// enteredFlight=false: a superseding press after flight resets entry,
// so its unstamped failure under live authority latches and Retry
// resumes; mutant keeps stale entry and the stamp conjunct (lines
// 90-91) swallows the failure. No exit/retry intervenes in either
// sub-drive: exit (lines 147/151) and retry-consume (line 104) would
// mask the remember() resets being pinned.
test('fresh press clears abandoned latch and stale enteredFlight (remember resets)', () => {
  { // (a) abandoned failure latch, then fresh press, then lane death
    const bus = createBus();
    let generation = 0;
    const dispose = installGameStartRecovery(bus, {
      currentGeneration: () => generation,
    });
    const failures = [];
    bus.on('game:load', () => { generation++; });
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:load', { slot: 'quick' });
    bus.emit('game:startFailed', { error: 'first load failed', stage: 'save-restore' });
    bus.emit('game:load', { slot: 'manual-2' });
    failures.length = 0;
    bus.emit('sim:laneFailed', { error: 'second lane died', site: 'sim-worker-ready' });
    assert.equal(failures.length, 1, 'fresh press cleared the abandoned latch (line 48): lane death on the new attempt reports; mutant drop of failure=null suppresses it via the line 54 guard');
    assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
    assert.equal(failures[0].error, 'second lane died');
    dispose();
  }
  { // (b) stale enteredFlight from a prior flight, then a fresh press
    const bus = createBus();
    let generation = 0, resumes = 0;
    const dispose = installGameStartRecovery(bus, {
      currentGeneration: () => generation,
      retryPreparedRun() { resumes++; return true; },
    });
    const launches = [];
    bus.on('game:new', (p) => { generation++; launches.push(p); });
    bus.emit('game:new', { seed: 1 });
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    bus.emit('game:new', { seed: 2 });
    bus.emit('game:startFailed', { error: 'second load failed' });
    bus.emit('game:retryStart');
    assert.equal(resumes, 1, 'fresh press reset enteredFlight (line 49): unstamped failure latches pre-entry for the new attempt and resumes; mutant keeps stale entry and swallows it at lines 90-91');
    assert.equal(launches.length, 2, 'resume path taken, no extra replay of either press');
    dispose();
  }
});

// (xiv) S3 (frozen line 151): dropping the exit enteredFlight reset
// leaves stale entry set in the menu document. The no-intent restart
// route (main.js:379-381) calls retryWorker() directly and reloads
// only on false. Correct post-exit: enteredFlight cleared,
// retryWorker reaches simulation.retry() and returns true. Mutant:
// stale entry returns false short-circuit, replacements 0, and the
// caller reloads the window instead of retrying the lane.
test('post-exit retryWorker route reaches simulation.retry instead of reloading', () => {
  const bus = createBus();
  let replacements = 0;
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { replacements++; return true; },
  });
  bus.emit('game:new', { seed: 42 });
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  bus.emit('game:exitToMenu');
  assert.equal(dispose.hasIntent(), false, 'exit cleared intent, so the main.js:381 no-intent route calls retryWorker directly');
  assert.equal(dispose.retryWorker(), true, 'post-exit retryWorker reaches simulation.retry (exit line 151 reset enteredFlight); mutant stale entry returns false');
  assert.equal(replacements, 1, 'simulation.retry called exactly once on the post-exit route');
  dispose();
});

// (xv) Killing pin for frozen line 139:
// `if (!workerRestart.restart(checkpoint, unavailable)) unavailable();`
// The stub in (ii) line 122 calls onReloadError(boom) itself before
// returning false, so deleting line 139 survives there. The real
// session (createWorkerRestartSession.restart) has silent false
// returns that never invoke the callback: attempts over the limit or
// no storage (line 206), storage-write throw (lines 209-212), and
// setTimeout throw (lines 235-241). Drive that shape: lane dies in
// flight (enteredFlight true, line 65-67), latch, Retry press ->
// retryWorker false via enteredFlight (line 37) -> checkpoint path
// (line 137) -> restart stub returns false silently. Correct: the
// line 139 fallback emits exactly one unavailable terminal with
// retryable:false (the back-only pane route, lines 130-134).
// Mutant (bare restart call): zero terminals, failures.length 0.
test('silent restart false after in-flight death emits one back-only terminal; retry after it is inert', async () => {
  const bus = createBus();
  let generation = 0, replacements = 0;
  const restarts = [];
  const dispose = installGameStartRecovery(bus, {
    currentGeneration: () => generation,
    retryStartingWorker() { replacements++; return true; },
    flightCheckpoint: () => ({ load: { slot: 'quick' } }),
    workerRestart: {
      restart(checkpoint) { restarts.push(checkpoint); return false; },
    },
  });
  const launches = [], failures = [];
  bus.on('game:new', (p) => { generation++; launches.push(p); });
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:new', { seed: 42 });
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  bus.emit('sim:laneFailed', { error: 'died in flight', site: 'flight' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(replacements, 0, 'retryWorker false via enteredFlight (line 37): simulation.retry never called');
  assert.deepEqual(restarts, [{ load: { slot: 'quick' } }], 'checkpoint path taken (line 137) and restart called exactly once');
  assert.equal(failures.length, 1, 'silent restart false falls back to unavailable() (line 139): exactly one terminal; mutant bare call emits zero');
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].retryable, false, 'back-only pane route: retryable false (lines 130-134)');
  assert.equal(failures[0].error, 'died in flight');
  assert.equal(failures[0].stage, 'flight');
  await flush();
  assert.equal(failures.length, 1, 'no second terminal on flush');
  bus.emit('game:retryStart');
  assert.equal(restarts.length, 1, 'retry press after the retryable:false terminal is inert: restart not called again (line 102)');
  assert.equal(failures.length, 1, 'inert retry press emits no second terminal');
  assert.equal(launches.length, 1, 'no replay of the original press');
  dispose();
});

// (xvi) Killing pin for frozen line 137:
// `(enteredFlight && flightCheckpoint?.()) || <intent checkpoint>`
// Production flightCheckpoint is main.js:322,
// `() => workerRecoveryCheckpoint(state, recoverySlot())`; the stub
// below returns the newest autosave slot B if it is ever consulted.
// Drive: pressed intent slot A (game:load quick), lane dies
// pre-entry (no ui:loadingHidden flight, so enteredFlight stays
// false, lines 65-67), Retry press -> retryWorker false (no
// retryStartingWorker wired) -> checkpoint selection. Correct:
// enteredFlight short-circuits, flightCheckpoint is never consulted
// (calls 0), and restart receives the intent-derived checkpoint
// {load:{slot:'quick'}} (lines 137-138). Mutant (drop
// enteredFlight&&): flightCheckpoint consulted once, restart
// receives {load:{slot:'autosave-B'}}.
test('pre-entry lane death restart checkpoint comes from pressed intent, not flight checkpoint', async () => {
  const bus = createBus();
  let checkpointCalls = 0;
  const restarts = [];
  const dispose = installGameStartRecovery(bus, {
    flightCheckpoint() { checkpointCalls++; return { load: { slot: 'autosave-B' } }; },
    workerRestart: {
      restart(checkpoint) { restarts.push(checkpoint); return true; },
    },
  });
  const loads = [], failures = [];
  bus.on('game:load', (p) => loads.push(p));
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:load', { slot: 'quick' });
  bus.emit('sim:laneFailed', { error: 'died before entry', site: 'sim-worker-ready' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(checkpointCalls, 0, 'pre-entry Retry never consults flightCheckpoint (line 137 enteredFlight conjunct); mutant calls it once');
  assert.deepEqual(restarts, [{ load: { slot: 'quick' } }], 'restart receives checkpoint derived from pressed intent {load:quick} (lines 137-138); drop enteredFlight&& mutant receives {load:autosave-B}');
  assert.deepEqual(failures, [], 'successful restart emits no unavailable terminal');
  assert.deepEqual(loads, [{ slot: 'quick' }], 'fallback restart taken, no replay of the press');
  await flush();
  assert.deepEqual(failures, [], 'no terminal on flush after the successful restart');
  dispose();
});

// (xvii) Killing pin for frozen line 137 falsy fallback:
// `(enteredFlight && flightCheckpoint?.()) || <intent checkpoint>`
// (x) pins a non-null flight checkpoint winning; (xvi) pins the
// pre-entry short-circuit never consulting flightCheckpoint. Neither
// pins a falsy flightCheckpoint result after entry. Production shape:
// main.js:322 wires flightCheckpoint to
// `workerRecoveryCheckpoint(state, recoverySlot())`, which is null at
// main.js:137 when recoverySlot is null — a new-game flight before its
// first durable save. Correct: null falls through to the intent
// checkpoint {newGame: payload} (lines 137-138), exactly the checkpoint
// the session stores as `{attempts, checkpoint}` (lines 207-211).
// Mutant (`enteredFlight ? flightCheckpoint?.() : intentCheckpoint`):
// restart receives null.
test('entered flight with null flight checkpoint falls back to intent checkpoint on restart', async () => {
  const bus = createBus();
  let generation = 0, replacements = 0, checkpointCalls = 0;
  const restarts = [];
  const dispose = installGameStartRecovery(bus, {
    currentGeneration: () => generation,
    retryStartingWorker() { replacements++; return true; },
    flightCheckpoint() { checkpointCalls++; return null; },
    workerRestart: {
      restart(checkpoint) { restarts.push(checkpoint); return true; },
    },
  });
  const launches = [], failures = [];
  bus.on('game:new', (p) => { generation++; launches.push(p); });
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:new', { seed: 42, starter: 'miner' });
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  bus.emit('sim:laneFailed', { error: 'died in flight', site: 'flight' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(checkpointCalls, 1, 'entered-flight Retry consults flightCheckpoint exactly once (line 137)');
  assert.equal(replacements, 0, 'retryWorker false via enteredFlight (line 37): simulation.retry never called');
  assert.equal(restarts.length, 1, 'checkpoint restart scheduled exactly once');
  assert.deepEqual(restarts, [{ newGame: { seed: 42, starter: 'miner' } }],
    'null flight checkpoint falls back to the intent checkpoint {newGame: payload} (lines 137-138); ternary mutant passes null');
  assert.equal(launches.length, 1, 'original press is not replayed mid-flight');
  assert.deepEqual(failures, [], 'successful restart emits no unavailable terminal');
  await flush();
  assert.deepEqual(failures, [], 'no terminal on flush after the successful restart');
  dispose();
});

// (xviii) Killing pin for frozen lines 37-38: retryWorker must clear
// laneFailure only on the success path, after the enteredFlight guard.
// Reviewer interleaving: the load failure latches FIRST, so the lane
// death report is suppressed by the line 54 guard (failure already
// latched). Retry keys the worker route on the retained laneFailure
// (line 112), retryWorker returns false via enteredFlight (line 37)
// WITHOUT the line 38 clear, and the checkpoint restart arms its
// pending reload. Back to menu inside that pending window: correct
// laneFailure is still retained, hadLaneFailure captures it at line
// 146, and exit takes backToMenu() at line 154 (fresh document), never
// plain clear(). Mutant (laneFailure=null moved above the guard): the
// failed retryWorker already cleared laneFailure, so hadLaneFailure is
// null and exit falls to the pending clear() at line 155 in the
// dead-lane document — backToMenu 0 / clear 1 instead of 1 / 0.
test('failed retryWorker retains laneFailure so exit inside restart window takes backToMenu', () => {
  const bus = createBus();
  let generation = 0, replacements = 0;
  const restarts = [], timers = [];
  const calls = { backToMenu: 0, clear: 0, cancelReload: 0 };
  let timerFired = false;
  const dispose = installGameStartRecovery(bus, {
    currentGeneration: () => generation,
    retryStartingWorker() { replacements++; return true; },
    flightCheckpoint: () => ({ load: { slot: 'quick' } }),
    workerRestart: {
      pending: null,
      restart(checkpoint) {
        restarts.push(checkpoint);
        this.pending = { attempts: 1, checkpoint };
        timers.push({ fn: () => { timerFired = true; }, ms: 100 });
        return true;
      },
      backToMenu() { calls.backToMenu++; },
      clear() { calls.clear++; },
      cancelReload() { calls.cancelReload++; },
    },
  });
  const failures = [];
  bus.on('game:new', () => { generation++; });
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:new', { seed: 42 });
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  bus.emit('game:startFailed', {
    error: 'texture upload failed', stage: 'save-restore', transitionGeneration: generation,
  });
  bus.emit('sim:laneFailed', { error: 'terminated', site: 'flight' });
  assert.equal(failures.length, 1, 'lane report suppressed by the latched load failure (line 54); only the emitted load failure is present');
  bus.emit('game:retryStart');
  assert.equal(replacements, 0, 'retryWorker false via enteredFlight (line 37): simulation.retry never called, line 38 clear not reached');
  assert.deepEqual(restarts, [{ load: { slot: 'quick' } }], 'checkpoint restart scheduled via retained laneFailure worker route (line 112)');
  assert.equal(timers.length, 1, 'one restart reload timer armed');
  assert.equal(timers[0].ms, 100, 'restart reload timer is the 100ms pending window');
  // Back press inside the window: the captured timer has not fired.
  bus.emit('game:exitToMenu');
  assert.equal(timerFired, false, 'exit pressed before the 100ms restart timer fired');
  assert.equal(calls.backToMenu, 1, 'retained laneFailure captured at line 146 takes backToMenu fresh-document branch (line 154); mutant cleared it in failed retryWorker and never calls backToMenu');
  assert.equal(calls.clear, 0, 'latched-lane exit never falls through to plain clear() (line 155); mutant clears once and keeps the dead lane in the menu document');
  dispose();
});

// (xix) Falsy/throwing replacement retention: retryWorker's
// laneFailure clear (line 38) runs only after the enteredFlight
// guard (line 37) AND a truthy replacement returns. (xviii) pins
// the enteredFlight short-circuit with the stub never reached;
// (xii) drives a falsy stub but never observes retention.
// Production reaches both other refusals: simulation.retry()
// returns false when the lane already reported ready
// (main.js:2103) or adoption fails (main.js:2105). Drive (a) a
// falsy replacement and (b) a throwing one pre-entry, so the stub
// IS reached (replacements 1 in both): correct laneFailure
// survives the failed retryWorker, the checkpoint restart arms,
// and exit inside that window takes backToMenu (line 154), never
// plain clear() (line 155). Mutant (laneFailure cleared between
// the line 37 guard and the replacement call): exit reads
// hadLaneFailure null and falls to the pending clear() at
// line 155 — backToMenu 0 / clear 1 in both drives. Drive (b)
// also pins the lines 118-119 catch: the thrown error becomes
// replacementError and surfaces exactly once via line 139.
test('falsy and throwing replacements retain laneFailure; exit takes backToMenu', () => {
  { // (a) falsy replacement: reached, refused, laneFailure retained
    const bus = createBus();
    let generation = 0, replacements = 0;
    const restarts = [], timers = [];
    const calls = { backToMenu: 0, clear: 0, cancelReload: 0 };
    const dispose = installGameStartRecovery(bus, {
      currentGeneration: () => generation,
      retryStartingWorker() { replacements++; return false; },
      flightCheckpoint: () => ({ load: { slot: 'quick' } }),
      workerRestart: {
        pending: null,
        restart(checkpoint) {
          restarts.push(checkpoint);
          this.pending = { attempts: 1, checkpoint };
          timers.push({ fn: () => {}, ms: 100 });
          return true;
        },
        backToMenu() { calls.backToMenu++; },
        clear() { calls.clear++; },
        cancelReload() { calls.cancelReload++; },
      },
    });
    const failures = [];
    bus.on('game:new', () => { generation++; });
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('game:startFailed', {
      error: 'texture upload failed', stage: 'save-restore', transitionGeneration: generation,
    });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    assert.equal(failures.length, 1, 'lane report suppressed by the latched load failure (line 54)');
    failures.length = 0;
    bus.emit('game:retryStart');
    assert.equal(replacements, 1, 'pre-entry falsy replacement is reached (unlike the enteredFlight short-circuit in (xviii)) and refuses');
    assert.deepEqual(restarts, [{ newGame: { seed: 42 } }], 'checkpoint restart armed from the pressed intent (lines 137-138) after the refused replacement');
    assert.equal(timers.length, 1, 'restart reload timer armed');
    assert.deepEqual(failures, [], 'successful restart emits no unavailable terminal');
    bus.emit('game:exitToMenu');
    assert.equal(calls.backToMenu, 1, 'laneFailure retained across the falsy replacement (line 38 clear not reached) captures hadLaneFailure (line 146) and takes backToMenu (line 154); clear-before-call mutant never calls it');
    assert.equal(calls.clear, 0, 'latched-lane exit never falls through to plain clear() (line 155); mutant clears once and keeps the dead lane in the menu document');
    dispose();
  }
  { // (b) throwing replacement: reached, throws, laneFailure retained, error visible once
    const bus = createBus();
    let generation = 0, replacements = 0;
    const boom = new Error('replacement exploded');
    const restarts = [], timers = [];
    const calls = { backToMenu: 0, clear: 0, cancelReload: 0 };
    const dispose = installGameStartRecovery(bus, {
      currentGeneration: () => generation,
      retryStartingWorker() { replacements++; throw boom; },
      flightCheckpoint: () => ({ load: { slot: 'quick' } }),
      workerRestart: {
        pending: null,
        restart(checkpoint) {
          restarts.push(checkpoint);
          this.pending = { attempts: 1, checkpoint };
          timers.push({ fn: () => {}, ms: 100 });
          return false;
        },
        backToMenu() { calls.backToMenu++; },
        clear() { calls.clear++; },
        cancelReload() { calls.cancelReload++; },
      },
    });
    const failures = [];
    bus.on('game:new', () => { generation++; });
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('game:startFailed', {
      error: 'texture upload failed', stage: 'save-restore', transitionGeneration: generation,
    });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    assert.equal(failures.length, 1, 'lane report suppressed by the latched load failure (line 54)');
    failures.length = 0;
    bus.emit('game:retryStart');
    assert.equal(replacements, 1, 'pre-entry throwing replacement is reached and throws once');
    assert.deepEqual(restarts, [{ newGame: { seed: 42 } }], 'checkpoint restart attempted from the pressed intent (lines 137-138) after the throw');
    assert.equal(failures.length, 1, 'thrown replacement error surfaces exactly once (line 139 unavailable with the line 119 replacementError)');
    assert.equal(failures[0].error, boom, 'terminal carries the thrown error, not the latched load error');
    assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
    assert.equal(failures[0].retryable, false, 'back-only pane route: retryable false (lines 130-134)');
    bus.emit('game:exitToMenu');
    assert.equal(calls.backToMenu, 1, 'laneFailure retained across the throwing replacement (line 38 clear not reached) takes backToMenu at exit (line 154); clear-before-call mutant never calls it');
    assert.equal(calls.clear, 0, 'latched-lane exit never falls through to plain clear() (line 155); mutant clears once and keeps the dead lane in the menu document');
    dispose();
  }
});

// (xx) discardScheduled conditional removal (lines 217-221),
// reload-throw catch (lines 228-233) and setTimeout-throw path
// (lines 235-242) of createWorkerRestartSession.restart. (iii) and
// (vii) drive only never-throwing views. (a) reload throws with
// the slot still holding this call's scheduled text: the record is
// removed (line 219 identity holds), onReloadError fires once with
// the thrown error (line 232), the session unwedges (line 230)
// and a successor restart schedules and reloads. (a2) a foreign
// record overwritten into the slot before the timer fires
// survives the same throw: discardScheduled removes only on exact
// text identity, so the successor record is preserved; the
// unconditional-remove mutant deletes it. (b) setTimeout throws:
// restart returns false cleanly (no throw escapes, onReloadError
// silent), its own storage write is discarded (lines 239-241),
// and a successor schedules once setTimeout works again.
// Mutants: unconditional remove dies in (a2); dropping the
// reload catch lets the throw escape timers[0](); dropping the
// setTimeout catch lets the throw escape restart (and strands
// the storage write).
test('reload throw discards only own record; setTimeout throw returns false cleanly', () => {
  { // (a) reload throws, own record in slot: removed, error once, successor schedules
    const tab = new Map(), timers = [];
    let reloads = 0, reloadThrows = true;
    const boom = new Error('reload exploded');
    const errors = [];
    const view = {
      sessionStorage: {
        getItem: (k) => tab.get(k) ?? null,
        setItem: (k, v) => tab.set(k, v),
        removeItem: (k) => tab.delete(k),
      },
      location: { reload() { if (reloadThrows) throw boom; reloads++; } },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    const session = createWorkerRestartSession(view);
    assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), true);
    assert.equal(timers.length, 1, 'restart arms one reload timer');
    assert.notEqual(view.sessionStorage.getItem(WORKER_RESTART_KEY), null, 'schedule stores its own restart record (lines 207-211)');
    timers[0](); // reload throws inside the guarded callback
    assert.equal(errors.length, 1, 'reload throw reports via onReloadError exactly once (line 232); dropped catch lets it escape the timer instead');
    assert.equal(errors[0], boom, 'onReloadError carries the thrown reload error');
    assert.equal(view.sessionStorage.getItem(WORKER_RESTART_KEY), null, 'own scheduled record discarded after reload throw (line 231 via the line 219 identity check); missing discard leaves it stored');
    assert.equal(session.reloading, false, 'reload throw unwedges the session (line 230)');
    timers[0]();
    assert.equal(errors.length, 1, 'retired timer cannot report a second time');
    reloadThrows = false;
    assert.equal(session.restart({ load: { slot: 'manual-2' } }, (e) => errors.push(e)), true, 'successor restart schedules after the reload throw');
    assert.equal(timers.length, 2, 'successor arms its own timer');
    timers[1]();
    assert.equal(reloads, 1, 'successor timer reloads exactly once');
    assert.equal(errors.length, 1, 'successor reload adds no second error');
  }
  { // (a2) reload throws, foreign record in slot: foreign preserved, error once, successor schedules
    const tab = new Map(), timers = [];
    let reloads = 0, reloadThrows = true;
    const boom = new Error('reload exploded');
    const errors = [];
    const view = {
      sessionStorage: {
        getItem: (k) => tab.get(k) ?? null,
        setItem: (k, v) => tab.set(k, v),
        removeItem: (k) => tab.delete(k),
      },
      location: { reload() { if (reloadThrows) throw boom; reloads++; } },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    const session = createWorkerRestartSession(view);
    assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), true);
    const ownText = view.sessionStorage.getItem(WORKER_RESTART_KEY);
    assert.notEqual(ownText, null, 'own scheduled record stored before the foreign overwrite');
    const foreignText = JSON.stringify({ attempts: 2, checkpoint: { load: { slot: 'successor' } } });
    assert.notEqual(foreignText, ownText, 'foreign record differs from own scheduled text, so identity must fail');
    view.sessionStorage.setItem(WORKER_RESTART_KEY, foreignText);
    timers[0](); // reload throws inside the guarded callback
    assert.equal(errors.length, 1, 'reload throw still reports via onReloadError exactly once (line 232)');
    assert.equal(errors[0], boom, 'onReloadError carries the thrown reload error');
    assert.equal(view.sessionStorage.getItem(WORKER_RESTART_KEY), foreignText, 'foreign/successor record preserved (line 219 identity check); unconditional-remove mutant deletes it');
    assert.equal(session.reloading, false, 'reload throw unwedges the session (line 230)');
    reloadThrows = false;
    assert.equal(session.restart({ load: { slot: 'manual-2' } }, (e) => errors.push(e)), true, 'successor restart schedules after the reload throw');
    assert.equal(timers.length, 2, 'successor arms its own timer');
    timers[1]();
    assert.equal(reloads, 1, 'successor timer reloads exactly once');
    assert.equal(errors.length, 1, 'successor reload adds no second error');
  }
  { // (b) setTimeout throws: clean false, storage cleaned, callback silent, successor schedules
    const tab = new Map(), timers = [];
    let reloads = 0, scheduleThrows = true;
    const errors = [];
    const view = {
      sessionStorage: {
        getItem: (k) => tab.get(k) ?? null,
        setItem: (k, v) => tab.set(k, v),
        removeItem: (k) => tab.delete(k),
      },
      location: { reload() { reloads++; } },
      setTimeout(fn) { if (scheduleThrows) throw new Error('timer exploded'); timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    const session = createWorkerRestartSession(view);
    assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), false, 'setTimeout throw returns false cleanly (lines 235-242); dropped catch lets it escape restart');
    assert.deepEqual(errors, [], 'no terminal callback on the setTimeout-throw path: onReloadError stays silent');
    assert.equal(view.sessionStorage.getItem(WORKER_RESTART_KEY), null, 'own storage write discarded (line 240 via the line 219 identity check); missing discard leaves the scheduled record behind');
    assert.equal(session.reloading, false, 'session unwedged after the schedule failure (line 239)');
    assert.equal(timers.length, 0, 'no timer armed');
    scheduleThrows = false;
    assert.equal(session.restart({ load: { slot: 'manual-2' } }, (e) => errors.push(e)), true, 'successor restart schedules once setTimeout works again');
    assert.equal(timers.length, 1, 'successor arms its timer');
    timers[0]();
    assert.equal(reloads, 1, 'successor timer reloads exactly once');
    assert.deepEqual(errors, []);
  }
});

// (xxi) Intent-identity conjunct of the fallback terminal
// (line 128: `intent !== retry`). (ii) pins the
// both-calls-back-and-refuses shape under the reported latch
// alone, with the intent unchanged. Drive that shape with the
// restart stub pressing a FRESH intent before calling back: the
// fresh remember() replaces the intent object (line 47), so both
// the callback report and the line 139 refusal fallback must
// stay silent against the successor. Mutant (intent conjunct
// dropped, reported latch kept): the callback emits one terminal
// carrying boom against the new attempt — failures 1 instead
// of 0.
test('fallback terminal stays silent when restart presses a fresh intent first', async () => {
  const bus = createBus();
  const boom = new Error('replacement exploded');
  const launches = [], restarts = [];
  const dispose = installGameStartRecovery(bus, {
    workerRestart: {
      restart(checkpoint, onReloadError) {
        restarts.push(checkpoint);
        bus.emit('game:new', { seed: 99 });
        onReloadError(boom);
        return false;
      },
    },
  });
  const failures = [];
  bus.on('game:new', (p) => launches.push(p));
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:new', { seed: 42 });
  bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.deepEqual(restarts, [{ newGame: { seed: 42 } }], 'restart attempted with the retry intent checkpoint (lines 137-138)');
  assert.deepEqual(launches, [{ seed: 42 }, { seed: 99 }], 'fresh press landed during restart before the callback');
  assert.deepEqual(failures, [], 'no terminal against the successor: intent identity (line 128) suppresses both the callback and the refusal fallback; dropped-conjunct mutant emits boom once');
  await flush();
  assert.deepEqual(failures, [], 'no terminal on flush against the successor');
  dispose();
});

// (xxii) Guard dispatch on latch (lines 93-94): a latched lane failure
// begins a 'failed-lane' generation; any other latched failure cancels
// the pending launch instead. Production wires the real guard
// (main.js:275,317). Mutants: dropping the begin, always cancelling,
// or always beginning each leave a generation / release observable
// below untouched. The spies delegate to the real guard, so generation,
// isCurrent, cancelWait and commit all run the production code.
test('latched lane failure begins failed-lane generation; plain failure cancels pending launch only', () => {
  function spyGuard(guard) {
    const calls = { begin: [], cancelPendingLaunch: 0 };
    const origBegin = guard.begin.bind(guard);
    const origCancel = guard.cancelPendingLaunch.bind(guard);
    guard.begin = (label) => { calls.begin.push(label); return origBegin(label); };
    guard.cancelPendingLaunch = () => { calls.cancelPendingLaunch++; return origCancel(); };
    calls.reset = () => { calls.begin.length = 0; calls.cancelPendingLaunch = 0; };
    return calls;
  }
  { // lane failure latched, no launch pending: begin still advances the
    // generation and supersedes the setup token; cancel would be a no-op.
    const bus = createBus();
    const guard = createRunTransitionGuard();
    const calls = spyGuard(guard);
    const setup = guard.begin('setup');
    calls.reset();
    const dispose = installGameStartRecovery(bus, {
      guard, currentGeneration: () => guard.generation,
    });
    bus.emit('game:load', { slot: 'quick' });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    assert.deepEqual(calls.begin, ['failed-lane'], 'laneFailure latch dispatches guard.begin(failed-lane) (line 93); dropped or cancel-swapped dispatch never begins it');
    assert.equal(calls.cancelPendingLaunch, 0, 'laneFailure latch never cancels a pending launch (line 94 is the else branch)');
    assert.equal(guard.generation, 2, 'begin advanced the generation past the setup token');
    assert.equal(guard.isCurrent(setup), false, 'setup token superseded by the failed-lane generation');
    dispose();
  }
  { // plain load failure latched, no launch pending: cancel is a no-op
    // and must NOT advance the generation; always-begin would.
    const bus = createBus();
    const guard = createRunTransitionGuard();
    const calls = spyGuard(guard);
    const setup = guard.begin('setup');
    calls.reset();
    const dispose = installGameStartRecovery(bus, {
      guard, currentGeneration: () => guard.generation,
    });
    bus.emit('game:load', { slot: 'quick' });
    bus.emit('game:startFailed', { error: 'texture upload failed', stage: 'save-restore' });
    assert.equal(calls.cancelPendingLaunch, 1, 'non-lane latch dispatches guard.cancelPendingLaunch() (line 94); dropped dispatch never calls it');
    assert.deepEqual(calls.begin, [], 'non-lane latch never begins a failed-lane generation; always-begin mutant records one here');
    assert.equal(guard.generation, 1, 'cancel with no pending launch leaves the generation untouched');
    assert.equal(guard.isCurrent(setup), true, 'setup token stays current when no launch was cancelled');
    dispose();
  }
  { // plain failure with a launch claimed: cancel releases its wait and
    // settles the token so it can never commit (runTransitionGuard
    // lines 22-28, 64-66) — the player-visible hung-launch guard.
    const bus = createBus();
    const guard = createRunTransitionGuard();
    const calls = spyGuard(guard);
    let cancels = 0;
    const launch = guard.claimNewGame({ seed: 1 });
    guard.bindWorkerWait(launch, () => { cancels++; });
    calls.reset();
    const dispose = installGameStartRecovery(bus, {
      guard, currentGeneration: () => guard.generation,
    });
    bus.emit('game:new', { seed: 1 });
    bus.emit('game:startFailed', { error: 'texture upload failed', stage: 'save-restore' });
    assert.equal(calls.cancelPendingLaunch, 1, 'plain latch cancels the pending launch exactly once (line 94)');
    assert.equal(cancels, 1, 'cancel releases the claimed launch wait');
    assert.equal(guard.commit(launch, () => assert.fail('released token must not commit')), false, 'cancelled launch token is settled and cannot commit');
    dispose();
  }
});

// (xxiii) save:error Continue route (lines 72-76): an admission-tagged
// save error takes the tracked Continue token and fails the restore
// with it (main.js:307-319 wires the real workerContinue, main.js:323
// failRestore -> failGameStart). Mutants: dropping `if (token)` calls
// failRestore with null and hangs the Continue card; dropping the
// `failure || laneFailure` guard consumes the token on an error that
// belongs to an already-latched attempt.
test('save:error routes through workerContinue.take to failRestore; guards keep the token on latched attempts', async () => {
  function setup(active = { value: true }) {
    const bus = createBus();
    const guard = createRunTransitionGuard();
    const workerContinue = installWorkerContinueTransition(bus, {
      workerActive: () => active.value,
      isCurrent: guard.isCurrent,
      finalize() {},
    });
    const failRestoreCalls = [];
    const dispose = installGameStartRecovery(bus, {
      guard, workerContinue,
      currentGeneration: () => guard.generation,
      retryStartingWorker() { return true; },
      failRestore(payload, token) { failRestoreCalls.push([payload, token]); },
    });
    return { bus, guard, workerContinue, failRestoreCalls, dispose };
  }
  { // untagged error ignored; tagged error fails the restore once with
    // the tracked token; a repeat takes nothing (discharged).
    const s = setup();
    const token = s.guard.begin('continue');
    s.workerContinue.track(token);
    const untagged = { error: 'no admission', slot: 'quick' };
    s.bus.emit('save:error', untagged);
    assert.deepEqual(s.failRestoreCalls, [], 'save:error without continueAdmission never reaches failRestore (line 73)');
    const payload = { continueAdmission: token.generation, error: 'restore exploded', slot: 'quick' };
    s.bus.emit('game:load', { slot: 'quick' });
    s.bus.emit('save:error', payload);
    assert.equal(s.failRestoreCalls.length, 1, 'tagged save:error fails the restore exactly once (lines 74-75)');
    assert.equal(s.failRestoreCalls[0][0], payload, 'failRestore receives the save:error payload');
    assert.equal(s.failRestoreCalls[0][1], token, 'failRestore receives the tracked Continue token');
    s.bus.emit('save:error', payload);
    assert.equal(s.failRestoreCalls.length, 1, 'discharged token cannot fail a second restore');
    s.dispose();
  }
  { // take returns null on a dead lane: failRestore must stay silent.
    const s = setup({ value: false });
    const token = s.guard.begin('continue');
    s.workerContinue.track(token);
    s.bus.emit('game:load', { slot: 'quick' });
    s.bus.emit('save:error', { continueAdmission: token.generation, error: 'restore exploded', slot: 'quick' });
    assert.deepEqual(s.failRestoreCalls, [], 'null token from take() never reaches failRestore (line 75 if(token)); dropped-check mutant calls it with null and hangs the Continue card');
    s.dispose();
  }
  { // take returns null on a superseded token: same silence.
    const s = setup();
    const token = s.guard.begin('continue');
    s.workerContinue.track(token);
    s.guard.begin('superseding');
    s.bus.emit('game:load', { slot: 'quick' });
    s.bus.emit('save:error', { continueAdmission: token.generation, error: 'restore exploded', slot: 'quick' });
    assert.deepEqual(s.failRestoreCalls, [], 'superseded token takes null and never reaches failRestore (line 75)');
    s.dispose();
  }
  { // latched failure guard: the error belongs to the latched attempt,
    // so take is never called and the token survives for the retry.
    const s = setup();
    const token = s.guard.begin('continue');
    s.workerContinue.track(token);
    s.bus.emit('game:load', { slot: 'quick' });
    s.bus.emit('game:startFailed', { error: 'texture upload failed', stage: 'save-restore' });
    const payload = { continueAdmission: token.generation, error: 'restore exploded', slot: 'quick' };
    s.bus.emit('save:error', payload);
    assert.deepEqual(s.failRestoreCalls, [], 'latched failure suppresses the save:error route (line 73 failure clause); dropped-guard mutant consumes the token and calls failRestore here');
    s.bus.emit('game:load', { slot: 'quick' });
    s.bus.emit('save:error', payload);
    assert.equal(s.failRestoreCalls.length, 1, 'token survived the suppressed error and fails the restore after the latch clears (remember line 48)');
    assert.equal(s.failRestoreCalls[0][1], token, 'surviving token is the originally tracked Continue token');
    s.dispose();
  }
  { // laneFailure guard isolated from the failure latch: lane death
    // before the press sets laneFailure with failure still null (the
    // queued report has not run when save:error lands synchronously).
    const s = setup();
    const token = s.guard.begin('continue');
    s.workerContinue.track(token);
    const failures = [];
    s.bus.on('game:startFailed', (p) => failures.push(p));
    s.bus.emit('sim:laneFailed', { error: 'terminated before press', site: 'worker-error' });
    s.bus.emit('game:load', { slot: 'quick' });
    const payload = { continueAdmission: token.generation, error: 'restore exploded', slot: 'quick' };
    s.bus.emit('save:error', payload);
    assert.deepEqual(s.failRestoreCalls, [], 'laneFailure suppresses the save:error route (line 73 laneFailure clause) even before the failure latch lands; dropped-guard mutant calls failRestore here');
    await flush();
    assert.equal(failures.length, 1, 'queued lane report latches after the press');
    s.bus.emit('game:retryStart');
    const retryToken = s.guard.begin('continue-retry');
    s.workerContinue.track(retryToken);
    s.bus.emit('save:error', { ...payload, continueAdmission: retryToken.generation });
    assert.equal(s.failRestoreCalls.length, 1, 're-tracked retry token fails the restore once the lane route clears laneFailure (line 38)');
    assert.equal(s.failRestoreCalls[0][1], retryToken, 'failRestore receives the retry Continue token');
    s.dispose();
  }
});

// (xxiv) Storage-write catch in restart (lines 209-212): denied
// sessionStorage (private mode / quota) and an unserializable
// checkpoint must return false silently — never throw out of
// restart() — so the caller can still show its terminal (line 139
// unavailable, or bootStartupFailure.js:113 showTerminal). Production
// session is created at main.js:207. Mutant removing the catch lets
// setItem / JSON.stringify throw straight out of restart().
test('denied storage and circular checkpoint return false from restart without throwing', () => {
  { // setItem denied: clean false, no timer, callback silent, unwedged
    const timers = [];
    let reloads = 0;
    const errors = [];
    const view = {
      sessionStorage: {
        getItem: () => null,
        setItem() { throw new Error('sessionStorage denied'); },
        removeItem() {},
      },
      location: { reload() { reloads++; } },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    const session = createWorkerRestartSession(view);
    assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), false, 'setItem throw returns false cleanly (line 212); removed catch lets it escape restart');
    assert.deepEqual(errors, [], 'no reload-error callback on the storage-write path: the synchronous false is the terminal signal');
    assert.equal(timers.length, 0, 'no reload timer armed');
    assert.equal(session.reloading, false, 'session unwedged after the denied write');
    assert.equal(reloads, 0, 'no reload attempted');
  }
  { // circular checkpoint: JSON.stringify throws inside the same try
    const tab = new Map(), timers = [];
    const errors = [];
    const view = {
      sessionStorage: {
        getItem: (k) => tab.get(k) ?? null,
        setItem: (k, v) => tab.set(k, v),
        removeItem: (k) => tab.delete(k),
      },
      location: { reload() {} },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    const session = createWorkerRestartSession(view);
    const circular = { load: { slot: 'quick' } };
    circular.self = circular;
    assert.equal(session.restart(circular, (e) => errors.push(e)), false, 'stringify throw returns false cleanly (lines 210-212); removed catch lets it escape restart');
    assert.deepEqual(errors, [], 'no reload-error callback on the stringify path');
    assert.equal(tab.get(WORKER_RESTART_KEY) ?? null, null, 'nothing stored for the unserializable checkpoint');
    assert.equal(timers.length, 0, 'no reload timer armed');
    assert.equal(session.reloading, false, 'session unwedged after the stringify failure');
  }
  { // wired through recovery: the silent false still reaches the
    // back-only terminal (line 139) instead of escaping the Retry press.
    const timers = [];
    const view = {
      sessionStorage: {
        getItem: () => null,
        setItem() { throw new Error('sessionStorage denied'); },
        removeItem() {},
      },
      location: { reload() {} },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    const session = createWorkerRestartSession(view);
    const bus = createBus();
    let replacements = 0;
    const dispose = installGameStartRecovery(bus, {
      retryStartingWorker() { replacements++; return true; },
      flightCheckpoint: () => ({ load: { slot: 'quick' } }),
      workerRestart: session,
    });
    const failures = [];
    bus.on('game:new', () => {});
    bus.on('game:startFailed', (p) => failures.push(p));
    bus.emit('game:new', { seed: 42 });
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    bus.emit('sim:laneFailed', { error: 'died in flight', site: 'flight' });
    failures.length = 0;
    bus.emit('game:retryStart');
    assert.equal(replacements, 0, 'entered-flight retryWorker short-circuits before simulation.retry (line 37)');
    assert.equal(failures.length, 1, 'denied storage still reaches exactly one back-only terminal (line 139); removed catch escapes the Retry press with none');
    assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
    assert.equal(failures[0].retryable, false, 'back-only pane route: retryable false (lines 130-134)');
    assert.equal(failures[0].error, 'died in flight');
    assert.equal(timers.length, 0, 'no reload timer armed');
    dispose();
  }
});

// (xxv) Constructor restore (lines 186-192): a record seeded by the
// previous document is adopted as pending (attempts in 1..limit with
// its checkpoint), so boot resumes the checkpoint and keeps the spent
// budget (main.js:208 pending, main.js:752 pending.checkpoint,
// bootEntry.js:137). Mutant dropping the restore loses both: pending
// null after a real reload-shaped seed.
test('constructor restores seeded pending record and its spent budget; invalid records stay null', () => {
  function seededSession(recordText, storageOverrides = {}) {
    const tab = new Map();
    if (recordText !== null) tab.set(WORKER_RESTART_KEY, recordText);
    const timers = [];
    const view = {
      sessionStorage: {
        getItem: (k) => tab.get(k) ?? null,
        setItem: (k, v) => tab.set(k, v),
        removeItem: (k) => tab.delete(k),
        ...storageOverrides,
      },
      location: { reload() {} },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    return { session: createWorkerRestartSession(view), tab, timers, view };
  }
  { // valid seed: pending adopted whole, checkpoint intact
    const record = { attempts: 1, checkpoint: { load: { slot: 'quick' } } };
    const { session } = seededSession(JSON.stringify(record));
    assert.deepEqual(session.pending, record, 'seeded record restored as pending (line 190); dropped-restore mutant leaves pending null after reload');
  }
  { // restored budget is spent: attempts 1 restored -> next schedule
    // stores attempts 2, while pending itself keeps the restored record
    // (lines 199-205: the scheduled record is never assigned to pending).
    const record = { attempts: 1, checkpoint: { load: { slot: 'quick' } } };
    const { session, tab } = seededSession(JSON.stringify(record));
    assert.equal(session.restart({ load: { slot: 'manual-2' } }, () => {}), true, 'restart schedules from the restored budget');
    assert.deepEqual(JSON.parse(tab.get(WORKER_RESTART_KEY)), { attempts: 2, checkpoint: { load: { slot: 'manual-2' } } }, 'scheduled record carries restored attempts + 1 (line 205); dropped restore would store attempts 1');
    assert.deepEqual(session.pending, record, 'pending still holds the restored record, never the scheduled one (lines 199-203)');
  }
  { // boundary seed at the limit restores (over-limit seeds do not, (xxvi))
    const record = { attempts: 2, checkpoint: { newGame: { seed: 7 } } };
    const { session } = seededSession(JSON.stringify(record));
    assert.deepEqual(session.pending, record, 'attempts at the limit still restore as pending (line 189)');
  }
  for (const [label, text] of [
    ['attempts over the limit', JSON.stringify({ attempts: 3, checkpoint: { load: { slot: 'quick' } } })],
    ['attempts zero', JSON.stringify({ attempts: 0, checkpoint: { load: { slot: 'quick' } } })],
    ['attempts non-integer', JSON.stringify({ attempts: 1.5, checkpoint: { load: { slot: 'quick' } } })],
    ['attempts string', JSON.stringify({ attempts: '1', checkpoint: { load: { slot: 'quick' } } })],
    ['malformed JSON', '{nope'],
  ]) {
    const { session } = seededSession(text);
    assert.equal(session.pending, null, `${label} does not restore as pending (line 189 integer/budget check, line 192 catch)`);
  }
  { // unreadable storage: constructor swallows and starts clean
    const { session } = seededSession(null, {
      getItem() { throw new Error('storage blocked'); },
    });
    assert.equal(session.pending, null, 'throwing getItem leaves pending null without throwing (line 192)');
  }
});

// (xxvi) Restart budget refusal (line 206): with the budget spent
// (restored attempts at the limit) or without tab storage, restart()
// returns false silently so the production caller shows its terminal
// instead of reloading forever (bootStartupFailure.js:113
// `if (!session.restart(...)) showTerminal(failure)`, reached live
// from main.js:755). Mutant dropping `attempts > WORKER_RESTART_LIMIT`
// schedules another reload and the terminal never shows. The attempts
// 1 boundary pins the limit from below so off-by-one mutants die too.
test('spent restart budget and missing storage refuse silently; presenter shows its terminal', () => {
  function sessionWith(tab, timers) {
    const view = {
      sessionStorage: {
        getItem: (k) => tab.get(k) ?? null,
        setItem: (k, v) => tab.set(k, v),
        removeItem: (k) => tab.delete(k),
      },
      location: { reload() {} },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    return createWorkerRestartSession(view);
  }
  { // direct: budget spent (restored attempts 2) -> false, no timer,
    // stored record untouched, callback silent
    const spent = JSON.stringify({ attempts: 2, checkpoint: { load: { slot: 'quick' } } });
    const tab = new Map([[WORKER_RESTART_KEY, spent]]), timers = [], errors = [];
    const session = sessionWith(tab, timers);
    assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), false, 'attempts past the limit refuse (line 206); dropped-limit mutant schedules and returns true');
    assert.deepEqual(errors, [], 'no reload-error callback on the refusal path: the synchronous false is the terminal signal');
    assert.equal(timers.length, 0, 'no reload timer armed past the limit');
    assert.equal(tab.get(WORKER_RESTART_KEY), spent, 'refusal leaves the spent record untouched');
    assert.equal(session.reloading, false, 'session unwedged after the refusal');
  }
  { // through the production presenter entry (main.js:755 ->
    // bootStartupFailure.js:113): the false shows the terminal pane
    // and clears the session instead of arming a reload loop.
    const spent = JSON.stringify({ attempts: 2, checkpoint: { load: { slot: 'quick' } } });
    const tab = new Map([[WORKER_RESTART_KEY, spent]]), timers = [];
    const session = sessionWith(tab, timers);
    const shown = [], reconnecting = [];
    const presenter = {
      setReconnecting(...args) { reconnecting.push(args); },
      show(pane) { shown.push(pane); },
    };
    presentWorkerRestartFailure({
      presenter, session, failure: new Error('lane died'), checkpoint: { load: { slot: 'quick' } },
    });
    assert.equal(shown.length, 1, 'spent budget shows the terminal pane exactly once (bootStartupFailure.js:113); dropped-limit mutant arms a reload and shows nothing');
    assert.equal(shown[0].code, 'SIM_WORKER_RESTART_FAILED', 'terminal pane is the restart-failed screen');
    assert.equal(shown[0].message, 'lane died', 'terminal carries the failure message');
    assert.deepEqual(reconnecting, [['worker', true]], 'reconnecting plate shown before the refusal');
    assert.equal(timers.length, 0, 'no reload timer armed');
    assert.equal(session.pending, null, 'showTerminal clears the spent session');
    assert.equal(tab.get(WORKER_RESTART_KEY) ?? null, null, 'showTerminal removes the spent record');
  }
  { // boundary from below: restored attempts 1 -> schedule allowed,
    // presenter stays on the reconnecting plate with no terminal
    const seeded = JSON.stringify({ attempts: 1, checkpoint: { load: { slot: 'quick' } } });
    const tab = new Map([[WORKER_RESTART_KEY, seeded]]), timers = [];
    const session = sessionWith(tab, timers);
    const shown = [];
    presentWorkerRestartFailure({
      presenter: { setReconnecting() {}, show(pane) { shown.push(pane); } },
      session, failure: new Error('lane died'), checkpoint: { load: { slot: 'quick' } },
    });
    assert.deepEqual(shown, [], 'attempts 1 schedules within budget: no terminal pane; >= limit mutant refuses here');
    assert.equal(timers.length, 1, 'one reload timer armed within budget');
  }
  { // no tab storage at all: same silent refusal, nothing armed
    const timers = [], errors = [];
    const view = {
      location: { reload() {} },
      setTimeout(fn) { timers.push(fn); return timers.length; },
      clearTimeout() {},
    };
    const session = createWorkerRestartSession(view);
    assert.equal(session.pending, null, 'no storage restores nothing');
    assert.equal(session.restart({ load: { slot: 'quick' } }, (e) => errors.push(e)), false, 'missing storage refuses (line 206 !storage clause)');
    assert.deepEqual(errors, [], 'no reload-error callback on the no-storage path');
    assert.equal(timers.length, 0, 'no reload timer armed without storage');
  }
});

// (xxvii) Exit cancelReload assertion (line 153): the exit handler
// always retires a queued restart reload before its branch. The
// uniquely observable shape is a fresh session (pending null — its
// scheduled record lives only in storage, lines 199-203) failed
// through the SIM_WORKER_UNAVAILABLE route with no laneFailure, so
// neither exit branch clears for it: only cancelReload stands between
// Back and the queued timer reloading the menu document. (xi) pins
// the stub count on the lane branch; this pins the real effect.
// Mutant deleting line 153: count 0, reloading stays true, and the
// stale timer reloads when it fires.
test('exit retires a queued reload timer via cancelReload on the no-branch route', () => {
  const tab = new Map(), timers = [];
  let reloads = 0;
  const view = {
    sessionStorage: {
      getItem: (k) => tab.get(k) ?? null,
      setItem: (k, v) => tab.set(k, v),
      removeItem: (k) => tab.delete(k),
    },
    location: { reload() { reloads++; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const session = createWorkerRestartSession(view);
  let cancelCalls = 0;
  const origCancel = session.cancelReload.bind(session);
  session.cancelReload = () => { cancelCalls++; return origCancel(); };

  const bus = createBus();
  let replacements = 0;
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { replacements++; return false; },
    workerRestart: session,
  });
  bus.emit('game:new', { seed: 42 });
  bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
  bus.emit('game:retryStart');
  assert.equal(replacements, 1, 'refused replacement reached on the unavailable route (line 112)');
  assert.equal(timers.length, 1, 'restart reload timer queued');
  assert.equal(session.reloading, true, 'reload pending before Back');
  assert.equal(session.pending, null, 'fresh session pending stays null while its record is only stored (lines 199-203)');
  assert.deepEqual(JSON.parse(tab.get(WORKER_RESTART_KEY)), { attempts: 1, checkpoint: { newGame: { seed: 42 } } }, 'scheduled record stored by the restart (lines 207-211)');
  cancelCalls = 0;
  bus.emit('game:exitToMenu');
  assert.equal(cancelCalls, 1, 'exit calls cancelReload exactly once (line 153); deleting the line leaves the queued timer armed');
  assert.equal(session.reloading, false, 'cancelReload unwedged the session (line 251-253 via clear)');
  assert.equal(tab.get(WORKER_RESTART_KEY) ?? null, null, 'queued record removed by the exit clear');
  timers[0]();
  assert.equal(reloads, 0, 'retired timer cannot reload after Back; dropped-cancel mutant reloads the menu document here');
  timers[0]();
  assert.equal(reloads, 0, 'retired timer stays retired on a second fire');
  dispose();
});

// (xxviii) Real backToMenu reload (lines 245-249): the exit handler
// calls workerRestart.backToMenu() on the latched-lane branch
// (line 154, main.js:317 session), and the session must clear its
// budget and reload into a fresh document — the dead lane cannot
// service a second launch in this one. Stub-count tests (xi)/(xviii)
// never ran the real method. Mutant dropping view.location.reload()
// leaves the player in the menu document with a closed worker.
test('real backToMenu clears the session and reloads; exit lane branch drives it', () => {
  const tab = new Map(), timers = [];
  let reloads = 0;
  const view = {
    sessionStorage: {
      getItem: (k) => tab.get(k) ?? null,
      setItem: (k, v) => tab.set(k, v),
      removeItem: (k) => tab.delete(k),
    },
    location: { reload() { reloads++; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const session = createWorkerRestartSession(view);
  assert.equal(session.restart({ load: { slot: 'quick' } }, () => {}), true, 'restart scheduled before Back');
  assert.notEqual(tab.get(WORKER_RESTART_KEY) ?? null, null, 'scheduled record stored');
  session.backToMenu();
  assert.equal(reloads, 1, 'backToMenu reloads the document (line 248); dropped-reload mutant leaves reloads 0 and the dead lane in the menu');
  assert.equal(session.pending, null, 'backToMenu clears pending budget (line 246)');
  assert.equal(session.reloading, false, 'backToMenu unwedges reloading via clear');
  assert.equal(tab.get(WORKER_RESTART_KEY) ?? null, null, 'backToMenu removes the stored record');
  timers[0]();
  assert.equal(reloads, 1, 'queued restart timer retired by the backToMenu clear adds no second reload');

  { // wired through the recovery exit handler (line 154)
    const tab2 = new Map(), timers2 = [];
    let reloads2 = 0;
    const view2 = {
      sessionStorage: {
        getItem: (k) => tab2.get(k) ?? null,
        setItem: (k, v) => tab2.set(k, v),
        removeItem: (k) => tab2.delete(k),
      },
      location: { reload() { reloads2++; } },
      setTimeout(fn) { timers2.push(fn); return timers2.length; },
      clearTimeout() {},
    };
    const realSession = createWorkerRestartSession(view2);
    const bus = createBus();
    const dispose = installGameStartRecovery(bus, { workerRestart: realSession });
    bus.emit('game:new', { seed: 42 });
    bus.emit('sim:laneFailed', { error: 'terminated', site: 'flight' });
    assert.equal(realSession.restart({ load: { slot: 'quick' } }, () => {}), true, 'restart armed before Back');
    bus.emit('game:exitToMenu');
    assert.equal(reloads2, 1, 'latched-lane exit reloads a fresh document via the real backToMenu (line 154 -> 248); dropped reload leaves the dead lane serving the menu');
    assert.equal(tab2.get(WORKER_RESTART_KEY) ?? null, null, 'stored restart record cleared on the way out');
    timers2[0]();
    assert.equal(reloads2, 1, 'queued restart timer adds no second reload after backToMenu');
    dispose();
  }
});

// (xxix) Killing pin for frozen line 113:
// `guard?.cancelPendingLaunch()` on the retry (replacement) route.
// The worker-wait Retry (main.js:380 restartSimWorker) synthesises its
// failure at lines 98-99 with NO latch dispatch, so neither lines 93-94
// nor (xxii)'s latch route can release the claimed launch: line 113 is
// the only release on this route. The replayed press re-enters the
// claim at main.js:684, where runTransitionGuard.js:48 dedups by key —
// still-claimed, claimNewGame returns null, main.js:685 returns early,
// and no fresh observeSimLaneReady is installed (main.js:2106): the
// loading worker-wait card hangs. (iv) drives this route with no guard
// wired and a passive listener, so the deletion survives there. This
// drive wires the real guard and claims exactly as main.js:684/698-704:
// correct releases the first launch (cancel called, its wait cancelled),
// the replay claims a fresh token, installs a fresh wait and commits.
// Mutant: cancel 0, replay token null, observes 1.
test('worker-wait retry releases the claimed launch so the replayed press claims and observes fresh', () => {
  const bus = createBus();
  const guard = createRunTransitionGuard();
  let cancelPendingCalls = 0, waitCancels = 0, replacements = 0, observes = 0, commits = 0;
  const origCancelPending = guard.cancelPendingLaunch.bind(guard);
  guard.cancelPendingLaunch = () => { cancelPendingCalls++; return origCancelPending(); };
  const dispose = installGameStartRecovery(bus, {
    guard, currentGeneration: () => guard.generation,
    retryStartingWorker() { replacements++; return true; },
  });
  const tokens = [];
  bus.on('game:new', (opts) => {
    const token = guard.claimNewGame(opts || {}); // main.js:684
    tokens.push(token);
    if (!token) return; // main.js:685: a deduped press installs no wait
    observes++; // main.js:2106: fresh observeSimLaneReady per claimed press
    guard.bindWorkerWait(token, () => { waitCancels++; }); // main.js:698-704
  });
  bus.emit('game:new', { seed: 42 });
  assert.notEqual(tokens[0], null, 'first press claims its launch (main.js:684)');
  assert.equal(observes, 1, 'first press installs its lane wait');
  assert.equal(cancelPendingCalls, 0, 'no failure latch dispatched before the worker-wait Retry (lines 98-99 synthesise internally)');
  bus.emit('game:retryStart', { source: 'worker-wait' }); // main.js:380
  assert.equal(cancelPendingCalls, 1, 'retry route releases the claimed launch (line 113); deleted-line mutant never calls cancelPendingLaunch on this route');
  assert.equal(waitCancels, 1, 'release cancels the claimed launch wait exactly once');
  assert.equal(replacements, 1, 'replacement lane takes over on the retry route');
  assert.equal(tokens.length, 2, 'replayed press reaches the claim');
  assert.notEqual(tokens[1], null, 'replayed press claims afresh once the dedup key is released (runTransitionGuard.js:48); mutant without line 113 returns null and main.js:685 hangs the loading card');
  assert.equal(observes, 2, 'replay installs a fresh observeSimLaneReady (main.js:2106); mutant observes nothing new');
  assert.equal(guard.commit(tokens[0], () => { commits++; }), false, 'released first token can never commit');
  assert.equal(guard.commit(tokens[1], () => { commits++; }), true, 'replayed launch commits exactly once');
  assert.equal(commits, 1);
  dispose();
});

// (xxx) Killing pin for frozen line 66:
// `if (payload?.mode === 'flight') enteredFlight = true;`
// The presenter emits {mode: state.mode} (loadingPresenter.js:1105),
// which is 'menu' during load attempts launched from the title (the
// veil hides before flight mode is set). Gate-deleted mutant marks
// enteredFlight there: retryWorker (line 37) refuses, so Retry falls
// to the checkpoint reload (lines 137-139) instead of replacing the
// lane and replaying. Every prior drive emits only {mode:'flight'}.
// Correct: pre-entry text (line 58 enteredFlight branch untouched),
// Retry replaces the lane once, replays the press, restarts nothing.
test('loadingHidden in menu mode does not mark entered flight; retry still replaces the lane', () => {
  const bus = createBus();
  let replacements = 0;
  const restarts = [];
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { replacements++; return true; },
    workerRestart: {
      pending: null,
      restart(checkpoint) { restarts.push(checkpoint); return true; },
    },
  });
  const launches = [], failures = [];
  bus.on('game:new', (p) => launches.push(p));
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:new', { seed: 42 });
  bus.emit('ui:loadingHidden', { mode: 'menu' }); // loadingPresenter.js:1105 shape during a load attempt from the title
  bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
  assert.equal(failures.length, 1, 'lane loss still latches exactly one terminal');
  assert.equal(failures[0].text, SIM_WORKER_UNAVAILABLE_TEXT, 'menu-mode hidden leaves enteredFlight false (line 66 gate): pre-entry text; gate-deleted mutant marks flight and reports the in-flight text');
  bus.emit('game:retryStart', { source: 'worker-wait' });
  assert.equal(replacements, 1, 'retryWorker still reaches simulation.retry (line 37 enteredFlight guard not tripped); mutant refuses and never calls it');
  assert.equal(launches.length, 2, 'lane-replacement route replays the press; mutant falls to the checkpoint reload with launches at 1');
  assert.deepEqual(restarts, [], 'no checkpoint reload fallback taken; mutant restarts from the intent checkpoint');
  dispose();
});

// (xxxi) Killing pin for frozen line 155, positive branch:
// `else if (workerRestart?.pending) workerRestart.clear();`
// Boot resumes a pending restart checkpoint (constructor restore,
// lines 189-191; main.js:752 pending.checkpoint) and keeps its spent
// budget in sessionStorage. An exit in that document with NO lane
// failure never takes backToMenu (line 154): only line 155 spends the
// restored record. (xi) asserts clear==0 on the lane branch and
// (xxvii) drives null-pending, so deleting the else-if survives both.
// Correct: clear() once through the real session, storage emptied,
// no reload. Mutant: clear 0, the spent record stays stored, and
// every cold open re-restores it.
test('exit with boot-restored pending and no lane failure clears the spent restart record', () => {
  const seeded = { attempts: 1, checkpoint: { load: { slot: 'quick' } } };
  const tab = new Map([[WORKER_RESTART_KEY, JSON.stringify(seeded)]]), timers = [];
  let reloads = 0;
  const view = {
    sessionStorage: {
      getItem: (k) => tab.get(k) ?? null,
      setItem: (k, v) => tab.set(k, v),
      removeItem: (k) => tab.delete(k),
    },
    location: { reload() { reloads++; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const session = createWorkerRestartSession(view);
  assert.deepEqual(session.pending, seeded, 'boot resumed the pending checkpoint with its spent budget (lines 189-191; main.js:752)');
  let clears = 0, backs = 0;
  const origClear = session.clear.bind(session);
  session.clear = () => { clears++; return origClear(); };
  const origBack = session.backToMenu.bind(session);
  session.backToMenu = () => { backs++; return origBack(); };
  const bus = createBus();
  const dispose = installGameStartRecovery(bus, { workerRestart: session });
  bus.emit('game:new', { seed: 42 });
  bus.emit('game:exitToMenu'); // no lane failure in this document: hadLaneFailure falsy (line 146)
  assert.equal(backs, 0, 'no lane failure: exit never takes the fresh-document backToMenu branch (line 154)');
  assert.equal(reloads, 0, 'no document reload on the spent-record route');
  assert.equal(clears, 1, 'pending-restored exit spends the record via clear() (line 155); deleted-branch mutant leaves it in sessionStorage and every cold open re-restores it');
  assert.equal(session.pending, null, 'pending budget spent at exit');
  assert.equal(tab.get(WORKER_RESTART_KEY) ?? null, null, 'stored record emptied at exit');
  assert.equal(timers.length, 0, 'no reload timer armed');
  dispose();
});

// (xxxii) Killing pin for frozen lines 58-59, pre-entry branch:
// `text: enteredFlight ? '<in-flight literal>' : SIM_WORKER_UNAVAILABLE_TEXT`
// The presenter shows this text verbatim for SIM_WORKER_UNAVAILABLE
// (loadingPresenter.js:1376, pane fill at :1406), so an always-flight
// mutant tells a player who never entered flight to reconnect to a
// flight that never started. (vi) pins the in-flight literal and
// SIM_WORKER_UNAVAILABLE_TEXT's constant value, but no drive asserts
// the PRE-ENTRY report text. Correct: exact pre-entry literal.
test('pre-entry lane failure reports the exact pre-entry text the presenter shows verbatim', () => {
  const bus = createBus();
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { return true; },
  });
  const failures = [];
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:load', { slot: 'quick' });
  // No ui:loadingHidden flight: enteredFlight stays false (lines 65-67).
  bus.emit('sim:laneFailed', { error: 'terminated', site: 'sim-worker-ready' });
  assert.equal(failures.length, 1, 'pre-entry lane loss latches exactly one terminal');
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].stage, 'sim-worker-ready');
  assert.equal(failures[0].retryable, true);
  assert.equal(failures[0].text, SIM_WORKER_UNAVAILABLE_TEXT, 'pre-entry report carries SIM_WORKER_UNAVAILABLE_TEXT (lines 58-59); always-flight-text mutant overwrites it with the in-flight sentence');
  assert.equal(failures[0].text, 'The simulation stopped. Retry to load this flight again.', 'exact pre-entry literal shown verbatim by the presenter (loadingPresenter.js:1376); (vi) pins only the in-flight literal');
  dispose();
});

// (xxxiii) Killing pin for frozen line 56 fallback:
// `stage: laneFailure.site || 'sim-worker-ready'`
// failLane emits site:null when a worker directive errors without a
// stack (simLaneMain.js:1551 `failLane(..., msg.stack || null)`, site
// stored null at :1477 and emitted at :1481). Every prior fixture
// carries a site string, so deleting the fallback survives: stage
// becomes null and the presenter defaults it to 'startup'
// (loadingPresenter.js:1369-1370), mislabelling the failure pane.
// Correct: stage === 'sim-worker-ready'.
test('lane failure with null site falls back to the sim-worker-ready stage', () => {
  const bus = createBus();
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { return true; },
  });
  const failures = [];
  bus.on('game:startFailed', (p) => failures.push(p));
  bus.emit('game:load', { slot: 'quick' });
  bus.emit('sim:laneFailed', { error: 'sim worker directive failed: boom', site: null }); // simLaneMain.js:1551 shape
  assert.equal(failures.length, 1, 'null-site lane loss still latches exactly one terminal');
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].error, 'sim worker directive failed: boom', 'lane error preserved through the fallback');
  assert.equal(failures[0].stage, 'sim-worker-ready', 'null site falls back to sim-worker-ready (line 56); dropped-fallback mutant leaves stage null and the presenter defaults it to startup (loadingPresenter.js:1369-1370)');
  dispose();
});
