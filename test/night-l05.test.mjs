import assert from 'node:assert/strict';
import test from 'node:test';

import { createAsyncAdmission } from '../src/render/asyncAdmission.js';
import { compileScenePipelinesSafely } from '../src/render/compilePipelinesSafely.js';
import {
  beginScenePipelineReadinessBatch,
  scenePipelineReadinessBatchOpen,
} from '../src/render/pipelineReadiness.js';

const flush = async (times = 6) => {
  for (let i = 0; i < times; i++) await new Promise((resolve) => queueMicrotask(resolve));
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeTimerQueue() {
  const timers = [];
  return {
    setTimer(fn, ms) {
      const timer = { fn, ms: Number(ms) || 0, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer(timer) { if (timer) timer.cleared = true; },
    pending() { return timers.filter((timer) => !timer.cleared).length; },
  };
}

function rejectedFields(promise) {
  return promise.then(() => ({ resolved: true }), (error) => ({ resolved: false, error }));
}

function fakeCanvas() {
  const listeners = new Map();
  return {
    adds: 0,
    addEventListener(type, fn) {
      this.adds += 1;
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    fire(type) { for (const fn of [...(listeners.get(type) || [])]) fn({ type }); },
    count(type) { return listeners.get(type)?.size || 0; },
  };
}

// Route-4 rig (ownsPipelineReadiness): real renderer.compile issue + capture,
// real device-queue poll loop inside pipelineReadiness, parallel extension so
// the readiness batch route is live. Each compile mints a fresh program
// wrapper with its own readiness counter; `polls` sums every isReady() call
// across wrappers, so N poll loops cost N times one loop's polls.
function ownedRouteRig({ ticks = 0 } = {}) {
  const canvas = fakeCanvas();
  const rig = {
    canvas,
    ticks,
    pollError: null,
    compileCalls: 0,
    polls: 0,
    currentGl: null,
    lost: false,
    resetCounts() { rig.compileCalls = 0; rig.polls = 0; },
  };
  const gl = {
    canvas,
    isContextLost: () => rig.lost,
    isProgram: () => true,
  };
  rig.gl = gl;
  rig.currentGl = gl;
  const props = {};
  rig.renderer = {
    domElement: canvas,
    properties: { get: () => props },
    getContext: () => rig.currentGl,
    extensions: { get: (name) => (name === 'KHR_parallel_shader_compile' ? {} : null) },
    info: { programs: [] },
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    compileAsync() { throw new Error('owned route must not use compileAsync'); },
    compile() {
      rig.compileCalls += 1;
      let local = 0;
      const program = {
        name: `p${rig.compileCalls}`,
        program: { name: `p${rig.compileCalls}` },
        isReady() {
          local += 1;
          rig.polls += 1;
          if (rig.pollError) {
            const error = rig.pollError;
            rig.pollError = null;
            throw error;
          }
          return local > rig.ticks;
        },
      };
      props.currentProgram = program;
      rig.renderer.info.programs.push(program.program);
      return new Set([{ isMaterial: true }]);
    },
  };
  return rig;
}

// A completed warm compile registers the device queue's permanent loss
// observer; snapshot after it so per-wait listener counts are exact.
async function warmedRig(options) {
  const rig = ownedRouteRig({ ticks: 0 });
  const subject = {};
  await compileScenePipelinesSafely(rig.renderer, subject, {}, subject);
  rig.resetCounts();
  rig.canvas.adds = 0;
  rig.baselineListeners = rig.canvas.count('webglcontextlost');
  return rig;
}

test('first caller cancel detaches only itself; cancel-all on the owned private-batch route stops the poll and releases listeners', async () => {
  const rig = await warmedRig();
  const subject = {}, camera = {};

  // First requester cancels, second survives and receives completion once.
  rig.ticks = 3;
  const gone = new AbortController();
  const staying = new AbortController();
  let deliveries = 0;
  const first = compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: gone.signal });
  const second = compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: staying.signal })
    .then((value) => { deliveries += 1; return value; });
  const issuedBy = Date.now() + 2000;
  while (rig.compileCalls < 2 && Date.now() < issuedBy) await sleep(5);
  assert.equal(rig.compileCalls, 2, 'both mutable scene snapshots have issued before cancellation');
  const departed = new Error('preview departed');
  gone.abort(departed);
  // Detach rejects through toAbortReason (asyncAdmission): a plain Error is
  // normalised to an AbortError carrying it as `cause`; only AbortError /
  // TimeoutError reasons pass through by identity. (This was the first
  // failing assertion — it masked the poll-stop checks below.)
  await assert.rejects(first, (error) => error.name === 'AbortError'
    && error.message === 'preview departed' && error.cause === gone.signal.reason);
  const survived = await second;
  assert.equal(deliveries, 1, 'surviving caller receives completion exactly once');
  assert.equal(survived.skipped, false);
  assert.equal(rig.compileCalls, 2, 'cancelling one does not restart the survivor');
  assert.equal(rig.canvas.count('webglcontextlost'), rig.baselineListeners);

  // Last owner release: cancel both while the join is still polling; the
  // underlying poll must stop across further drives and listeners return to
  // baseline.
  rig.ticks = 1e9;
  rig.resetCounts();
  rig.canvas.adds = 0;
  const c1 = new AbortController(), c2 = new AbortController();
  const both = [
    compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: c1.signal }),
    compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: c2.signal }),
  ];
  const outcomes = both.map(rejectedFields);
  const deadline = Date.now() + 2000;
  while ((rig.polls === 0 || rig.canvas.adds < 2) && Date.now() < deadline) await sleep(5);
  assert.ok(rig.polls > 0, 'the active poll loop is running before cancel-all');
  c1.abort('owner one departed');
  c2.abort('owner two departed');
  const settled = await Promise.all(outcomes);
  assert.deepEqual(settled.map((s) => s.resolved), [false, false]);
  assert.ok(settled.every((s) => s.error.name === 'AbortError'),
    'cancelled callers settle with the admission abort contract');
  const pollsAtCancel = rig.polls;
  await sleep(50);
  assert.equal(rig.polls, pollsAtCancel, 'poll count is stable across further drives after last-owner release');
  assert.equal(rig.canvas.count('webglcontextlost'), rig.baselineListeners,
    'per-wait canvas listeners are released with the last owner');
  assert.equal(rig.canvas.adds, 2, 'both active snapshots installed a listener');
});

// Global-cohort route: a caller-opened readiness batch owns the poll
// (pipelineReadiness drain -> watchShaderLinks over the cohort's union of
// programs). The wrapper entry owns no batch there, so last-owner detach
// rejects its callers and removes the entry but CANNOT stop the shared poll;
// it stops when the batch owner closes the batch, which also releases the
// per-wait canvas listener (retained until the cohort settles).
test('global cohort route: cancel-all rejects callers; the shared poll stops only when the batch owner closes', async () => {
  const rig = await warmedRig();
  assert.equal(scenePipelineReadinessBatchOpen(), false, 'no global batch leaks into this test');
  rig.ticks = 1e9; // cohort programs never link on their own
  const batch = beginScenePipelineReadinessBatch(rig.renderer);
  try {
    assert.equal(scenePipelineReadinessBatchOpen(), true);
    const subject = {}, camera = {};
    const c1 = new AbortController(), c2 = new AbortController();
    const both = [
      compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: c1.signal }),
      compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: c2.signal }),
    ];
    const outcomes = both.map(rejectedFields);
    batch.drain().then(() => {}, () => {}); // the opener drains its cohort
    const deadline = Date.now() + 2000;
    while (rig.polls === 0 && Date.now() < deadline) await sleep(5);
    assert.ok(rig.polls > 0, 'the cohort poll loop is running');
    assert.equal(rig.canvas.adds, 2, 'one listener per scene snapshot');
    const pollsAtCancel = rig.polls;
    c1.abort('cohort owner one departed');
    c2.abort('cohort owner two departed');
    const settled = await Promise.all(outcomes);
    assert.deepEqual(settled.map((s) => s.resolved), [false, false],
      'cancel-all rejects both callers on a shared batch too');
    assert.ok(settled.every((s) => s.error.name === 'AbortError'));
    // No per-entry stop exists on this route: the cohort watch keeps polling
    // the (never-ready) program until its owner closes the batch.
    const pollDeadline = Date.now() + 2000;
    while (rig.polls === pollsAtCancel && Date.now() < pollDeadline) await sleep(5);
    assert.ok(rig.polls > pollsAtCancel,
      'shared cohort poll is not stopped by one entry\'s last-owner detach');
    assert.equal(rig.canvas.count('webglcontextlost'), rig.baselineListeners + 2,
      'per-wait listener is retained until the cohort settles');
  } finally {
    batch.close();
  }
  await flush();
  const pollsAtClose = rig.polls;
  await sleep(50);
  assert.equal(rig.polls, pollsAtClose, 'closing the owned batch stops the cohort poll');
  assert.equal(rig.canvas.count('webglcontextlost'), rig.baselineListeners,
    'per-wait canvas listener released when the cohort settles');
  assert.equal(scenePipelineReadinessBatchOpen(), false, 'global batch fully closed');

  // The torn-down entry does not block a later call: fresh compile succeeds.
  rig.ticks = 0;
  rig.resetCounts();
  const subject = {}, camera = {};
  const fresh = await compileScenePipelinesSafely(rig.renderer, subject, camera);
  assert.equal(fresh.skipped, false);
  assert.equal(rig.compileCalls, 1, 'fresh call issued its own compile after cohort close');
});

// Route-3 rig: no setRenderTarget, so the wrapper awaits renderer.compileAsync
// directly (the test/preview adapter contract). Deferreds let the test drive
// late settlement deterministically.
function compileAsyncRig() {
  const deferreds = [];
  const rig = {
    calls: 0,
    currentGl: { name: 'gl-a' },
    deferreds,
    renderer: null,
  };
  rig.renderer = {
    getContext: () => rig.currentGl,
    info: { programs: [] },
    compileAsync() {
      rig.calls += 1;
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      deferreds.push({ resolve, reject });
      return promise;
    },
  };
  return rig;
}

test('device replacement starts a fresh wait; late success from the replaced context is delivered unchanged', async () => {
  const rig = compileAsyncRig();
  const subject = {}, camera = {};
  const stale = compileScenePipelinesSafely(rig.renderer, subject, camera);
  rig.currentGl = { name: 'gl-b' }; // device replaced mid-wait
  const fresh = compileScenePipelinesSafely(rig.renderer, subject, camera);
  assert.equal(rig.calls, 2, 'the new-context waiter starts a fresh underlying wait, never joins the old one');
  rig.deferreds[1].resolve();
  assert.deepEqual(await fresh, { skipped: false, method: 'compileAsync' });
  rig.deferreds[0].resolve(); // late completion from the retired context
  // Before-L05 parity: the wrapper delivered the underlying success unchanged.
  // Only the join-time snapshot separates contexts (calls === 2 above); there
  // is no deliver-time conversion to skipped/contextLost.
  assert.deepEqual(await stale, { skipped: false, method: 'compileAsync' },
    'late success is delivered unchanged, with no skipped/contextLost conversion');
});

test('device replacement on the owned route: new context compiles fresh, old wait settles lost', async () => {
  const rig = await warmedRig();
  const subject = {}, camera = {};
  rig.ticks = 1e9;
  const oldWait = compileScenePipelinesSafely(rig.renderer, subject, camera);
  const canvasB = fakeCanvas();
  const glB = { canvas: canvasB, isContextLost: () => rig.lost, isProgram: () => true };
  rig.currentGl = glB;
  rig.ticks = 0;
  rig.resetCounts();
  const fresh = await compileScenePipelinesSafely(rig.renderer, subject, camera);
  assert.equal(fresh.skipped, false, 'new-context waiter receives its own completion');
  assert.equal(rig.compileCalls, 1, 'new-context waiter issued its own compile on the new device');
  rig.canvas.fire('webglcontextlost'); // retires the old context generation
  const oldResult = await oldWait;
  assert.equal(oldResult.contextLost, true, 'old-context waiter settles lost, never with the new result');
  assert.equal(oldResult.skipped, true);
});

test('late rejection after cancel-all is observed and releases the join', async () => {
  const rig = compileAsyncRig();
  const subject = {}, camera = {};
  const unhandled = [];
  const tripwire = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', tripwire);
  const additions = [];
  const removals = [];
  const realAdd = AbortSignal.prototype.addEventListener;
  const realRemove = AbortSignal.prototype.removeEventListener;
  AbortSignal.prototype.addEventListener = function (...args) {
    additions.push(this);
    return realAdd.apply(this, args);
  };
  AbortSignal.prototype.removeEventListener = function (...args) {
    removals.push(this);
    return realRemove.apply(this, args);
  };
  try {
    const a = new AbortController(), b = new AbortController();
    const first = rejectedFields(compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: a.signal }));
    const second = rejectedFields(compileScenePipelinesSafely(rig.renderer, subject, camera, subject, { signal: b.signal }));
    assert.equal(rig.calls, 2, 'each snapshot has its own compile');
    a.abort('first departed');
    b.abort('second departed');
    const [fa, fb] = await Promise.all([first, second]);
    assert.ok(!fa.resolved && fa.error.name === 'AbortError');
    assert.ok(!fb.resolved && fb.error.name === 'AbortError');
    rig.deferreds[1].reject(new Error('second late failure'));
    rig.deferreds[0].reject(new Error('late compile failure'));
    await flush(10);
    await sleep(10);
    assert.deepEqual(unhandled, [], 'late underlying rejection is observed, not unhandled');
    assert.equal(additions.filter((s) => s === a.signal).length, 1);
    assert.equal(additions.filter((s) => s === b.signal).length, 1);
    assert.equal(removals.filter((s) => s === a.signal).length, 1, 'first caller listener released on detach');
    assert.equal(removals.filter((s) => s === b.signal).length, 1, 'last caller listener released on teardown');

    const again = compileScenePipelinesSafely(rig.renderer, subject, camera);
    assert.equal(rig.calls, 3, 'a later call starts a fresh wait after teardown');
    rig.deferreds[2].resolve();
    assert.deepEqual(await again, { skipped: false, method: 'compileAsync' });
  } finally {
    AbortSignal.prototype.addEventListener = realAdd;
    AbortSignal.prototype.removeEventListener = realRemove;
    process.off('unhandledRejection', tripwire);
  }
});

test('admission waits on the same work each observe it separately; an abort detaches only its waiter', async () => {
  const clock = fakeTimerQueue();
  const timers = { setTimer: clock.setTimer, clearTimer: clock.clearTimer };

  // Native-work derivation from the restored wait() (asyncAdmission.js:87-113):
  // line 88 registers Promise.resolve(work).then(noop, noop) and line 102,
  // inside the executor, registers Promise.resolve(work).then(handler,
  // handler) — 2 .then registrations per wait. Two waits on the same native
  // promise register 4; a settled re-wait registers 2 more. Promise.resolve
  // of a native promise returns it identically, so counting
  // Promise.prototype.then calls whose receiver is the work during the
  // synchronous wait() calls pins exactly those registrations.
  let resolveNative;
  const nativeWork = new Promise((resolve) => { resolveNative = resolve; });
  const realThen = Promise.prototype.then;
  const countingThen = (counter) => function (...args) {
    if (this === nativeWork) counter.count += 1;
    return realThen.apply(this, args);
  };
  const nativeCounter = { count: 0 };
  Promise.prototype.then = countingThen(nativeCounter);
  const nativeA = createAsyncAdmission({ label: 'native-a', ...timers });
  const nativeB = createAsyncAdmission({ label: 'native-b', ...timers });
  let nativeFirst;
  let nativeSecond;
  try {
    nativeFirst = nativeA.wait(nativeWork);
    nativeSecond = nativeB.wait(nativeWork);
    assert.equal(nativeCounter.count, 4, 'two waits on one native promise register 2 .then handlers each');
  } finally {
    Promise.prototype.then = realThen;
  }
  resolveNative({ ok: true });
  assert.deepEqual(await nativeFirst, { ok: true });
  assert.deepEqual(await nativeSecond, { ok: true });
  nativeA.finish();
  nativeB.finish();

  // Settled re-wait: the same 2 registrations, settling immediately.
  const settledCounter = { count: 0 };
  Promise.prototype.then = countingThen(settledCounter);
  const nativeC = createAsyncAdmission({ label: 'native-c', ...timers });
  let nativeThird;
  try {
    nativeThird = nativeC.wait(nativeWork);
    assert.equal(settledCounter.count, 2, 'settled re-wait registers its own observation + executor handler');
  } finally {
    Promise.prototype.then = realThen;
  }
  assert.deepEqual(await nativeThird, { ok: true }, 'settled-work re-wait settles immediately with the value');
  nativeC.finish();

  // Custom-thenable derivation: each Promise.resolve(thenable) assimilates by
  // calling thenable.then once, so the two Promise.resolve(work) calls per
  // wait (lines 88 and 102) invoke it twice per wait — 4 for two waits. The
  // rig stores every resolver because each assimilation gets its own.
  let thenCalls = 0;
  const resolvers = [];
  const work = {
    then(resolve) {
      thenCalls += 1;
      resolvers.push(() => resolve({ ok: true }));
    },
  };
  const a = createAsyncAdmission({ label: 'waiter-a', ...timers });
  const b = createAsyncAdmission({ label: 'waiter-b', ...timers });
  const first = rejectedFields(a.wait(work));
  const second = b.wait(work);
  let secondSettled = false;
  second.then(() => { secondSettled = true; }, () => { secondSettled = true; });
  await flush();
  assert.equal(thenCalls, 4, 'two waits assimilate the thenable twice each (observation + executor), never once shared');
  a.abort('a departed');
  const fa = await first;
  assert.equal(fa.resolved, false);
  assert.equal(fa.error.name, 'AbortError');
  assert.match(fa.error.message, /a departed/);
  await flush();
  assert.equal(secondSettled, false, 'surviving admission still waits for the work');
  for (const fire of resolvers) fire();
  assert.deepEqual(await second, { ok: true });
  b.finish();
  assert.equal(clock.pending(), 0);
});

test('admission cancel-all leaves each wait to absorb the late rejection; a fresh wait re-observes the work', async () => {
  const clock = fakeTimerQueue();
  const timers = { setTimer: clock.setTimer, clearTimer: clock.clearTimer };
  // Same custom-thenable derivation as above: 2 Promise.resolve(work)
  // assimilations per wait (asyncAdmission.js:88 and :102), so two waits
  // assimilate 4 times and the fresh wait adds 2 more (6 total). Each
  // assimilation receives its own reject callback; the rig stores them all.
  let thenCalls = 0;
  const rejecters = [];
  const work = {
    then(_resolve, reject) {
      thenCalls += 1;
      rejecters.push(() => reject(new Error('late decode failure')));
    },
  };
  const unhandled = [];
  const tripwire = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', tripwire);
  try {
    const a = createAsyncAdmission({ label: 'gone-a', ...timers });
    const b = createAsyncAdmission({ label: 'gone-b', ...timers });
    const first = rejectedFields(a.wait(work));
    const second = rejectedFields(b.wait(work));
    await flush();
    assert.equal(thenCalls, 4, 'two waits assimilate the thenable twice each, as in the resolve rig above');
    a.abort('a retired');
    b.abort('b retired');
    const [fa, fb] = await Promise.all([first, second]);
    assert.ok(!fa.resolved && fa.error.name === 'AbortError');
    assert.ok(!fb.resolved && fb.error.name === 'AbortError');
    for (const fire of rejecters) fire();
    await flush(10);
    assert.deepEqual(unhandled, [], 'late work rejection after cancel-all is observed by each wait observation');

    // A fresh wait assimilates the work twice more and rejects with its reason.
    const c = createAsyncAdmission({ label: 'fresh-c', ...timers });
    const third = rejectedFields(c.wait(work));
    await flush();
    assert.equal(thenCalls, 6, 'fresh wait re-observes the work twice (observation + executor)');
    // Firing every stored rejecter is harmless: settled assimilations ignore it.
    for (const fire of rejecters) fire();
    const fc = await third;
    assert.equal(fc.resolved, false);
    assert.equal(fc.error.message, 'late decode failure');
    c.finish();
    assert.equal(clock.pending(), 0);

    // Bypass paths unchanged: non-object work resolves with the value, and
    // an already-aborted admission rejects immediately with the abort reason
    // (toAbortReason-normalised) without waiting on the work.
    const plain = createAsyncAdmission({ label: 'plain-d', ...timers });
    assert.equal(await plain.wait(42), 42);
    assert.equal(await plain.wait(null), null);
    plain.finish();
    const pre = new AbortController();
    pre.abort('already gone');
    const gone = createAsyncAdmission({ label: 'gone-e', signal: pre.signal, ...timers });
    const fg = await rejectedFields(gone.wait(Promise.resolve({ ok: true })));
    assert.equal(fg.resolved, false);
    assert.equal(fg.error.name, 'AbortError');
    assert.match(fg.error.message, /already gone/);
    gone.finish();
    assert.equal(clock.pending(), 0);
  } finally {
    process.off('unhandledRejection', tripwire);
  }
});

// Private-batch poll failure: a throw inside the poll tick (isReady() on a
// disposed handle) rejects drain without settling the batch waiters. The
// wrapper must preserve that failure — close the owned batch so the wait
// settles, then reject every caller with the original error — instead of
// swallowing it and stranding the wait (and its joinable entry) forever.
test('a poll throw rejects only the failed snapshot and leaves later compiles healthy', async () => {
  const rig = await warmedRig();
  const subject = {}, camera = {};
  const thrown = new Error('program isReady on a disposed handle');
  rig.pollError = thrown;
  rig.resetCounts();
  rig.canvas.adds = 0;
  const unhandled = [];
  const tripwire = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', tripwire);
  let deliveries = 0;
  try {
    const first = compileScenePipelinesSafely(rig.renderer, subject, camera);
    const second = compileScenePipelinesSafely(rig.renderer, subject, camera);
    first.then(() => { deliveries += 1; }, () => { deliveries += 1; });
    second.then(() => { deliveries += 1; }, () => { deliveries += 1; });
    const [fa, fb] = await Promise.all([rejectedFields(first), rejectedFields(second)]);
    await flush();
    assert.equal(fa.resolved, false, 'private-batch wait rejects on a poll throw instead of hanging');
    assert.equal(fb.resolved, true, 'a failed poll does not poison the other snapshot');
    assert.strictEqual(fa.error, thrown,
      'waiter rejects with the original poll error (identity), as the standalone watch did before L05');
    assert.equal(deliveries, 2, 'each waiter delivered exactly once');
    assert.equal(rig.compileCalls, 2, 'two separate snapshots');
    assert.equal(rig.canvas.adds, 2, 'one listener per wait');
    assert.equal(rig.canvas.count('webglcontextlost'), rig.baselineListeners,
      'per-wait canvas listener released when the failed batch settles the wait');
    const pollsAtReject = rig.polls;
    assert.ok(pollsAtReject >= 1, 'the throwing poll ran');
    await sleep(50);
    assert.equal(rig.polls, pollsAtReject, 'poll stopped after the throw: tick count stable');
    assert.deepEqual(unhandled, [], 'drain rejection is observed, not unhandled');

    const fresh = await compileScenePipelinesSafely(rig.renderer, subject, camera);
    assert.equal(fresh.skipped, false);
    assert.equal(rig.compileCalls, 3,
      'subsequent same-subject call compiled fresh instead of joining the failed entry');
  } finally {
    process.off('unhandledRejection', tripwire);
  }
});

test('a new mesh added during linking gets its own compile', async () => {
  const seen = [];
  let release;
  const firstLink = new Promise(resolve => { release = resolve; });
  const renderer = { compileAsync(scene) {
    seen.push(scene.children.slice());
    return seen.length === 1 ? firstLink : Promise.resolve();
  } };
  const scene = { children: ['hull'] }, camera = {};
  const first = compileScenePipelinesSafely(renderer, scene, camera);
  await Promise.resolve();
  scene.children.push('engine');
  const second = compileScenePipelinesSafely(renderer, scene, camera);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(seen, [['hull'], ['hull', 'engine']]);
});
