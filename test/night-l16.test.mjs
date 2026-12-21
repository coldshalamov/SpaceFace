/*
 * L16 (NIGHT-2 run 20261219T000100Z) — derive-first census, then parity pins.
 *
 * Frontier/selection inventory in the write set (src/core/bootScheduler.js,
 * bootWork.js, bootShellPacing.js):
 *  - bootScheduler.js: NO task queue, enqueue, drain, filter/sort, priority or
 *    comparator exists. measure() runs one synchronous unit (lines 17-27);
 *    checkpoint() is an O(1) budget/deadline/isInputPending gate (28-39) whose
 *    yield delegates to afterPresent() in pacedSlice.js (external owner).
 *    snapshot() copies at most 512 diagnostic timings once per snapshot (40).
 *  - bootWork.js: reportBootWork iterates the listeners Set directly (6-16).
 *    createBootWorkMeter.pending() scans all jobs (67-76) but its only live
 *    caller is the stall handler (loadingPresenter.js:893) and jobs <= 512.
 *    createBootWorkAccumulator.accept() rescans its jobs table per receipt
 *    (122-128), jobs <= 128: before-count = J row visits per accept, J <= 128.
 *    Neither is a drain: there is no priority, tie-break, deadline or awaited
 *    task selection to reorder.
 *  - bootShellPacing.js: pacedBootShellYield is O(1) per call — one shared
 *    worldHandoff promise coalesces concurrent callers (136-148) or a slice
 *    budget gate (152-164). No queue. yieldUntilPresentHandoff armed BOTH a
 *    rAF->postTask callback and a 100 ms bound timer and cancelled neither:
 *    the loser fired as a settled no-op (H3, fixed in bootShellPacing.js).
 *
 * Actual drain owners (outside the write set, named exact sites):
 *  - src/core/bootSystemInit.js:10 filters systems once, :20 walks the ordered
 *    snapshot by index. Selection is O(1) per step; blocked (no-init) rows are
 *    read once in total (counting seam in test (i) below). A reentrant push
 *    during init joins the NEXT drain, not this one.
 *  - src/core/pacedSlice.js:85 pending[], :195-208 promote (findIndex+splice+
 *    unshift), :210-228 pickTask scans every pending row per pick including
 *    ticket>through / due>now / estimate-blocked rows, :237-269
 *    runAfterPresent picks up to MAX_STARTS=4 times per batch plus one empty
 *    pick. Before-count there: P <= 512 rows, <= 5 picks/batch, <= 2560 row
 *    visits/batch. That frontier is real but its ownership is outside L16's
 *    write set, so no queue is invented here.
 *
 * Verdicts: H1 false in the write set (no per-step filter/sort; only the
 * bounded bootWork aggregation scans above). H2 n/a in the write set (indexed
 * snapshot preserves order; blocked rows cannot starve ready ones). H3 real
 * in yieldUntilPresentHandoff's losing callback — disarmed on settle. H4 true
 * for the write-set drain frontier: already direct, no new queue built.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBootScheduler } from '../src/core/bootScheduler.js';
import { runBootInitializers } from '../src/core/bootSystemInit.js';
import { pacedBootShellYield } from '../src/core/bootShellPacing.js';
import {
  createBootWorkAccumulator, observeBootWork, reportBootWork,
} from '../src/core/bootWork.js';

// (i) Blocked rows ahead of ready rows: the live drain
// (bootSystemInit.js) reads each blocked system's `init` exactly once in
// total — the one filter pass — never once per drain step. Hypothetical
// per-step rescan before-count would be blockedReads = steps x blocked.
test('L16(i)(ii) blocked systems ahead scan once total; reentrant push waits for the next drain', async () => {
  const calls = [];
  const reads = new Map();
  let time = 0;
  const counting = (name, init) => {
    const system = { name };
    let count = 0;
    Object.defineProperty(system, 'init', {
      enumerable: true,
      get() { count++; reads.set(name, count); return init; },
    });
    return system;
  };
  let pushed = false;
  const a = counting('a', () => {
    calls.push('a');
    time += 5;
    if (!pushed) { pushed = true; systems.push(c); }
  });
  const c = { name: 'c', init() { calls.push('c'); time += 5; } };
  const systems = [
    counting('blocked-a', undefined),
    a,
    counting('blocked-b', undefined),
    { name: 'b', init() { calls.push('b'); time += 5; } },
  ];
  const attempted = [];
  const metrics = await runBootInitializers(
    systems, {}, { now: () => time, yieldToMain: () => {} }, attempted,
  );
  assert.deepEqual(calls, ['a', 'b'], 'ready systems drain in exact authored order; reentrant c not in this snapshot');
  assert.deepEqual(attempted.map((s) => s.name), ['a', 'b']);
  assert.equal(metrics.tasks, 2);
  assert.equal(reads.get('blocked-a'), 1, 'blocked row read once by the single filter pass, not per drain step');
  assert.equal(reads.get('blocked-b'), 1);
  assert.equal(reads.get('a'), 2, 'ready row: one filter read + one call read');

  // The reentrantly pushed system joins the NEXT drain of the same list.
  const attempted2 = [];
  const metrics2 = await runBootInitializers(
    systems, {}, { now: () => time, yieldToMain: () => {} }, attempted2,
  );
  assert.deepEqual(calls, ['a', 'b', 'a', 'b', 'c']);
  assert.deepEqual(attempted2.map((s) => s.name), ['a', 'b', 'c']);
  assert.equal(metrics2.tasks, 3);
});

// (i)+(iv) bootWork accumulator parity: an incomplete (blocked) job keeps the
// pending slot over a completed job regardless of insertion order; completing
// it promotes the verdict to it. Before-count: J <= 128 row visits per accept
// (bootWork.js:122-128) — this pin holds the sequence exact if that scan is
// ever replaced with maintained totals.
test('L16(i)(iv) accumulator keeps blocked job pending until it completes, totals exact', () => {
  const acc = createBootWorkAccumulator({ id: 'gpu-resources', progress: 0.9 });
  const first = acc.accept({ key: 1, kind: 'textures', total: 10, completed: 4 });
  assert.equal(first.pending.kind, 'textures');
  assert.equal(first.total, 10);
  assert.equal(first.completed, 4);
  const second = acc.accept({ key: 2, kind: 'geometry', total: 20, completed: 20 });
  assert.equal(second.pending.kind, 'textures', 'a completed job never steals pending from the blocked one');
  assert.equal(second.total, 30);
  assert.equal(second.completed, 24);
  assert.equal(second.lastCompletedKind, 'geometry');
  const third = acc.accept({ key: 1, kind: 'textures', total: 10, completed: 10 });
  assert.equal(third.pending, null);
  assert.equal(third.lastCompletedKind, 'textures');
  assert.equal(third.completed, 30);
  assert.equal(third.total, 30);
});

// (ii) Reentrant measure inside a running unit, plus (iv) deadline/budget
// literals: budget 4 ms, finite deadline returned by the yield holds the next
// checkpoint null inside budget and yields at the deadline itself.
test('L16(ii)(iv) nested measure counts once each; checkpoint deadline literals preserved', async () => {
  let time = 0;
  let yields = 0;
  const scheduler = createBootScheduler({
    budgetMs: 4,
    now: () => time,
    yieldToMain: () => { yields++; return 1000; },
  });
  const out = scheduler.measure('outer', () => {
    scheduler.measure('inner', () => { time += 1; });
    time += 1;
    return 'done';
  });
  assert.equal(out, 'done');
  assert.equal(scheduler.snapshot().tasks, 2, 'reentrant inner measure is counted exactly once');
  assert.equal(scheduler.checkpoint(), null, '2 ms spent of a 4 ms budget: no yield');
  time += 2;
  await scheduler.checkpoint();
  assert.equal(yields, 1, 'budget spent at 4 ms: yields');
  time = 5;
  assert.equal(scheduler.checkpoint(), null, 'fresh budget (1 ms) before finite deadline 1000: no yield');
  time = 1000;
  await scheduler.checkpoint();
  assert.equal(yields, 2, 'at the deadline itself the gate yields');
});

// (iii) Cancel at yield, then re-enter: when the 100 ms bound wins the pacing
// handoff, the queued frame callback is cancelled (the H3 orphan fix) instead
// of posting a settled background task next frame. Re-entry settles through
// the handoff without touching the wrapped fast yield.
test('L16(iii) pacing handoff bound win cancels the losing frame callback', async (t) => {
  const overlay = { style: { display: '' }, classList: { contains: () => false }, dataset: {} };
  const doc = {
    hidden: false,
    documentElement: { classList: { contains: () => false } },
    getElementById: (id) => (id === 'boot-overlay' ? overlay : null),
  };
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const prevCancel = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
  let rafRequests = 0;
  const cancelled = [];
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    value: () => { rafRequests++; return 4242; }, configurable: true, writable: true,
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {
    value: (id) => { cancelled.push(id); }, configurable: true, writable: true,
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let fastYields = 0;
  try {
    const pending = pacedBootShellYield(() => { fastYields++; });
    assert.equal(rafRequests, 1, 'spent slice budget hands off to a compositor frame');
    t.mock.timers.tick(100);
    await pending;
    assert.deepEqual(cancelled, [4242], 'bound win disarms the queued frame callback — no orphan postTask');
    assert.equal(fastYields, 0, 'boot-shell pacing path never calls the wrapped fast yield');

    const again = pacedBootShellYield(() => { fastYields++; });
    if (rafRequests === 2) t.mock.timers.tick(100);
    await again;
    assert.equal(fastYields, 0, 're-entry after the handoff settles through pacing, unchanged');
  } finally {
    t.mock.timers.reset();
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
    if (prevRaf) Object.defineProperty(globalThis, 'requestAnimationFrame', prevRaf);
    else delete globalThis.requestAnimationFrame;
    if (prevCancel) Object.defineProperty(globalThis, 'cancelAnimationFrame', prevCancel);
    else delete globalThis.cancelAnimationFrame;
  }
});

// (iii)+(v) Abandonment removes callbacks: a listener that unsubscribes itself
// mid-report (cancel at the yield point) never fires again, and survivors keep
// the exact report sequence. Counts are the orphan census: before fix/dispose
// the owner would keep receiving agentless receipts.
test('L16(v) self-unsubscribing observer fires once; survivors keep exact sequence', () => {
  const owner = {};
  const seen = [];
  const survivor = [];
  const off = observeBootWork((receipt) => { seen.push(receipt.tag); off(); });
  const offSurvivor = observeBootWork((receipt) => { survivor.push(receipt.tag); });
  reportBootWork(owner, { tag: 'one' });
  reportBootWork(owner, { tag: 'two' });
  reportBootWork(owner, { tag: 'three' });
  assert.deepEqual(seen, ['one'], 'abandoned observer receives no orphan callbacks');
  assert.deepEqual(survivor, ['one', 'two', 'three']);
  offSurvivor();
  reportBootWork(owner, { tag: 'four' });
  assert.deepEqual(survivor, ['one', 'two', 'three'], 'explicit unsubscribe removes the callback outright');
});
