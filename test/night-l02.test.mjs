// L02 trial (EMBER-NIGHT): two doors wait on the same phase name with DIFFERENT handles.
// B starts while A's span is still open; A then completes and is aborted. B's span, progress
// credit and cancellation must stand independently, and identical repeated publications must
// do no listener work. Before the fix, B's watch on a different promise for the same stage
// reused A's open token: the span kept A's start time, A's late settlement closed B's span
// and took B's progress credit, and A's abort closed the span B owned. The timeline half
// failed the same way: bootMark pushed a row and a performance entry on every identical
// per-tick progress call.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createBootLedger,
  createLoadSession,
  dropLoadSession,
  ensureLoadSession,
  replaceLoadSession,
  watchOpeningHandles,
} from '../src/core/loadSession.js';
import { bootMark, bootMarkOnce, ensureBootTimeline } from '../src/core/bootTimeline.js';

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

test('two doors, same phase, different handles: the superseded waiter settles and aborts as a no-op', async () => {
  let now = 10;
  const ledger = createBootLedger(() => now);
  let notices = 0;
  ledger.onChange(() => { notices += 1; });

  let settleA;
  const doorA = createLoadSession();
  doorA.promises.pipelinePrecompile = new Promise((resolve) => { settleA = resolve; });
  watchOpeningHandles(doorA, ledger);
  assert.equal(notices, 1, 'A begin publishes once');
  assert.deepEqual(ledger.open(), ['pipelinePrecompile']);

  // B starts on its own handle for the same phase while A's span is still open.
  now = 20;
  let settleB;
  const doorB = createLoadSession();
  doorB.promises.pipelinePrecompile = new Promise((resolve) => { settleB = resolve; });
  watchOpeningHandles(doorB, ledger);
  assert.equal(ledger.spans().length, 1, 'one span row for the phase');
  assert.equal(ledger.spans()[0].startMs, 20, 'B owns the span from its own arrival, not A start');
  assert.equal(ledger.spans()[0].endMs, null);
  assert.equal(ledger.label(), 'Compiling shaders');
  assert.equal(notices, 3, 'transfer is one end plus one begin, no more');

  // Identical repeated watches (the frame-loop producers) publish nothing.
  watchOpeningHandles(doorB, ledger);
  watchOpeningHandles(doorB, ledger);
  watchOpeningHandles(doorB, ledger);
  assert.equal(notices, 3, 'identical repeats do no listener work');
  assert.equal(ledger.spans()[0].startMs, 20);

  // A completes after B started: B progress and span stand.
  settleA(true);
  await flush();
  assert.deepEqual(ledger.open(), ['pipelinePrecompile'], 'A completion does not close B wait');
  assert.equal(ledger.spans()[0].endMs, null);
  assert.equal(doorA.veil.work.sequence, 0, 'the superseded door takes no progress credit');
  assert.equal(doorB.veil.work.sequence, 0);
  assert.equal(notices, 3, 'A settlement publishes nothing under B ownership');

  // A cancellation after B started must not cancel B.
  doorA.abort('replaced');
  assert.deepEqual(ledger.open(), ['pipelinePrecompile'], 'A abort does not close B span');
  assert.equal(notices, 3);

  // B terminal verdict: its own settlement closes its span and earns its credit.
  now = 35;
  settleB(true);
  await flush();
  assert.deepEqual(ledger.open(), []);
  assert.equal(ledger.spans()[0].endMs, 35);
  assert.equal(ledger.spans()[0].ms, 15);
  assert.equal(doorB.veil.work.sequence, 1, 'only the owning session is credited');
  assert.equal(notices, 4, 'B terminal settlement publishes once');

  doorB.abort('test');
  assert.equal(notices, 4, 'aborting a settled span publishes nothing');
});

test('replace and drop disconnect the superseded waiter on the live session route', async () => {
  let now = 100;
  const ledger = createBootLedger(() => now);
  const owner = {};
  const state = { render: {} };
  const first = ensureLoadSession(owner, state);
  let settleFirst;
  first.promises.pipelinePrecompile = new Promise((resolve) => { settleFirst = resolve; });
  watchOpeningHandles(first, ledger);
  assert.deepEqual(ledger.open(), ['pipelinePrecompile']);

  const second = replaceLoadSession(owner, state, { reason: 'mode-loading' });
  assert.deepEqual(ledger.open(), [], 'replace settles the superseded wait');
  now = 140;
  let settleSecond;
  second.promises.pipelinePrecompile = new Promise((resolve) => { settleSecond = resolve; });
  watchOpeningHandles(second, ledger);
  assert.equal(ledger.spans()[0].startMs, 140, 'the new door owns its span from its arrival');

  settleFirst(true);
  await flush();
  assert.deepEqual(ledger.open(), ['pipelinePrecompile'], 'dead door completion cannot close the live span');
  assert.equal(first.veil.work.sequence, 0);
  assert.equal(second.veil.work.sequence, 0);

  dropLoadSession(owner, state, 'renderer-disposed');
  assert.deepEqual(ledger.open(), [], 'drop settles the live wait through its abort');
  settleSecond(true);
  await flush();
  assert.deepEqual(ledger.open(), [], 'a dropped waiter never reopens or republishes');
  assert.equal(second.veil.work.sequence, 0, 'a dropped session takes no credit for its late settlement');
});

test('identical repeated boot marks publish once; a changed mark is a transition and lands', () => {
  const perfMarks = [];
  let tick = 0;
  const host = {
    performance: {
      now: () => { tick += 1; return tick; },
      timeOrigin: 0,
      mark: (name) => { perfMarks.push(String(name)); },
    },
  };
  const timeline = ensureBootTimeline(host);
  const rowsAtStart = timeline.marks.length;

  const first = bootMark('stage:authored-library', 'Building the world', host);
  const again = bootMark('stage:authored-library', 'Building the world', host);
  const third = bootMark('stage:authored-library', 'Building the world', host);
  assert.equal(again, first, 'identical repeat returns the same row');
  assert.equal(third, first);
  assert.equal(timeline.marks.length, rowsAtStart + 1, 'three identical marks land one row');
  assert.deepEqual(perfMarks, ['sf:stage:authored-library'], 'one performance entry for the repeats');

  // Direct timeline.mark coalesces the same way for probe callers.
  timeline.mark('stage:authored-library', 'Building the world');
  assert.equal(timeline.marks.length, rowsAtStart + 1);
  assert.equal(perfMarks.length, 1);

  // A changed detail is a meaningful transition, and returning to the earlier mark after an
  // intervening one lands again (consecutive coalescing, not a page-wide dedupe).
  bootMark('stage:authored-library', 'Placing ships', host);
  bootMark('stage:authored-library', 'Building the world', host);
  assert.equal(timeline.marks.length, rowsAtStart + 3);
  assert.equal(perfMarks.length, 3);

  // bootMarkOnce keeps its stronger name-ever semantics.
  assert.ok(bootMarkOnce('title-visible', null, host));
  assert.equal(bootMarkOnce('title-visible', null, host), null);
});
