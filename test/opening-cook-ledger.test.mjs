import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import {
  beginOpeningCookLedger,
  createPipelineAdmissionTracker,
  createSlicedYield,
  formatOpeningCookLedger,
  recordOpeningCookStep,
  waitForOpeningGpuResources,
} from '../src/render/pipelineReadiness.js';

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('a loading-deferred admission lane never flushes itself; only an explicit drain moves it', async () => {
  // The mechanism behind the 12 s + 6 s opening-cook timeouts: while loading defers auto-flush,
  // resumeAutoFlush() only re-polls the hold, so a compile an upgrade job awaits cannot settle
  // until someone captures and drains the lane.
  const batches = [];
  const tracker = createPipelineAdmissionTracker((subjects) => {
    batches.push(subjects.length);
    return Promise.resolve({ ok: true });
  }, {
    deferAutoFlush: () => true,
    scheduleResume: (callback) => setTimeout(callback, 1),
  });
  let settled = false;
  const compiled = tracker.compile({ id: 'ship_mule' }).then(() => { settled = true; });
  tracker.resumeAutoFlush();
  await wait(30);
  assert.equal(settled, false);
  assert.deepEqual(batches, []);
  assert.equal(tracker.queuedCount, 1);
  assert.equal(tracker.pendingCount, 1);
  assert.equal(tracker.settledCount, 0);

  const plan = tracker.capturePending();
  await tracker.waitForCaptured(plan);
  await compiled;
  assert.equal(settled, true);
  assert.deepEqual(batches, [1]);
  assert.equal(tracker.queuedCount, 0);
  assert.equal(tracker.pendingCount, 0);
  assert.equal(tracker.settledCount, 1);
});

test('one drain issues every queued admission as a single cohort', async () => {
  const batches = [];
  const tracker = createPipelineAdmissionTracker((subjects) => {
    batches.push(subjects.map((subject) => subject.id));
    return Promise.resolve();
  }, { deferAutoFlush: () => true });
  const compiles = ['a', 'b', 'c'].map((id) => tracker.compile({ id }));
  await tracker.waitForCaptured(tracker.capturePending());
  await Promise.all(compiles);
  assert.deepEqual(batches, [['a', 'b', 'c']]);
  assert.equal(tracker.settledCount, 3);
});

test('cook ledger rows carry wall ms, outcome, detail, and time since the cook began', async () => {
  const render = {};
  const ledger = beginOpeningCookLedger(render, 'opening');
  assert.equal(render.openingCookLedger, ledger);
  const started = performance.now();
  await wait(5);
  const row = recordOpeningCookStep(render, 'live.openingComposition', started, 'timeout', {
    pending: 4,
    ids: '323/324',
    ignored: undefined,
  });
  assert.equal(row.step, 'live.openingComposition');
  assert.equal(row.outcome, 'timeout');
  assert.ok(row.ms >= 4, `ms ${row.ms}`);
  assert.ok(row.t >= row.ms - 1);
  assert.equal(row.pending, 4);
  assert.equal('ignored' in row, false);
  recordOpeningCookStep(render, 'lane', NaN, 'sample', { queued: 3 });
  const line = formatOpeningCookLedger(render.openingCookLedger);
  assert.match(line, /^\[render\] opening ledger \d+ ms: live\.openingComposition \d+ms timeout \(pending=4,ids=323\/324\)/);
  assert.match(line, /lane samples 1$/);
  assert.doesNotMatch(line, /queued=3/);
});

test('the opening wait records how each gate ended', async () => {
  const state = {
    mode: 'loading',
    render: {
      prepareOpeningGpuResources: async () => ({ skipped: false }),
      prepareLiveSectorBeforeFlight: () => new Promise(() => {}),
    },
  };
  const info = console.info;
  const lines = [];
  console.info = (line) => { lines.push(line); };
  try {
    // presentBudgetMs: the live-sector gate's own ceiling is 120 s; shrink it so the timeout path runs in ms.
    assert.equal(await waitForOpeningGpuResources(state, 20, { presentBudgetMs: 20 }), false);
  } finally {
    console.info = info;
  }
  const steps = state.render.openingCookLedger.map((row) => `${row.step}:${row.outcome}`);
  assert.deepEqual(steps, [
    'begin:resolved',
    'wait.prepareOpeningGpuResources:resolved',
    'wait.prepareLiveSectorBeforeFlight:timeout',
  ]);
  // A cook that outlives the gate logs only when it really ends.
  assert.deepEqual(lines, []);
});

test('a sliced yield lets small items share a frame and always yields when forced', async () => {
  let clock = 0;
  let frames = 0;
  const sliced = createSlicedYield(async () => { frames += 1; }, { sliceMs: 8, now: () => clock });
  clock = 3;
  assert.equal(await sliced(), false);
  clock = 7;
  assert.equal(await sliced(), false);
  clock = 9;
  assert.equal(await sliced(), true);
  assert.equal(frames, 1);
  clock = 10;
  assert.equal(await sliced(), false, 'a new slice starts after the real yield');
  assert.equal(await sliced(true), true);
  assert.equal(frames, 2);
  assert.equal(sliced.yields, 2);
});

test('the live cook compiles its touch subjects as one cohort before drawing them', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('state.render.cookLiveSceneGpu = async');
  const end = renderer.indexOf('state.render.prepareLiveSectorAfterJump = async', start);
  assert.ok(start >= 0 && end > start);
  const cook = renderer.slice(start, end);
  assert.match(cook,
    /beginScenePipelineReadinessBatch\(renderer\)[\s\S]*?await cohort\.drain\([\s\S]*?cohort\.close\(\);[\s\S]*?Promise\.allSettled\(issued\)[\s\S]*?cohort\.restoreEntryTarget\(\);[\s\S]*?touch\(subject\)/);
  assert.doesNotMatch(cook, /issued\.push\(await /, 'never await a compile inside the cohort issue loop');
});

test('the live-sector cook flushes the admission lane while it waits', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('state.render.prepareLiveSectorBeforeFlight = async');
  const end = renderer.indexOf('state.render.cookLiveSceneGpu = async', start);
  assert.ok(start >= 0 && end > start);
  const cook = renderer.slice(start, end);
  assert.match(cook, /const flushPipelinesBehindShell = \(\) =>/);
  assert.match(cook, /if \(cookStale\(\) \|\| recook \|\| liveSectorPipelineFlush/);
  const reserveStart = cook.indexOf('startRunFlightReserveBehindShell();');
  const reserveAwait = cook.lastIndexOf('await (runFlightReservePromise || startRunFlightReserveBehindShell());');
  const openingWait = cook.indexOf('waitForOpeningCompositionSettled(state, {');
  const openingAwait = cook.indexOf('const opening = await openingPromise;');
  const broadCook = cook.indexOf('await state.render.cookLiveSceneGpu({');
  assert.ok(reserveStart > openingWait && reserveStart < openingAwait,
    'flight stock starts once opening-picture jobs are kicked, then overlaps their settle');
  // LOAD-1: the stock's own admissions then wait behind the opening picture's pending set
  // (bounded), so a first launch's player hull is not queued behind the wave's stock bodies.
  assert.match(cook, /_buildRunFlightReserve\(\s*cookStale,\s*flushPipelinesBehindShell,\s*\{ waitForOpening: true \}/,
    'LOAD-1: a first launch hands the opening picture the admission lane before stock');
  assert.ok(reserveAwait > broadCook,
    'the broad arena cook runs alongside the reserve instead of waiting for it');
  assert.ok(reserveAwait > openingAwait,
    'the veil still waits for the reserve promise started beside the arena cook');
  // Again takes the keep-GPU recook path: the sector is cooked but the run is new, so the run's
  // flight stock is rebuilt there too, behind the shell, before the rehearsal pass.
  const keepGpu = cook.slice(cook.indexOf('reattachResidentGpuMeshes(this);'), cook.indexOf("reason: 'session-recook-keep-gpu'"));
  assert.match(keepGpu, /const recookFlightReserve = observePipelineAdmission\(this\._buildRunFlightReserve\(recookStale,/);
  assert.ok(keepGpu.indexOf('const recookFlightReserve') < keepGpu.indexOf('this._drainPendingMeshBuilds();')
    && keepGpu.indexOf('await recookFlightReserve;') > keepGpu.indexOf('live.sessionRecookRehearsal'),
    'the same-sector recook overlaps stock with mesh rebuilds and the rehearsal, then waits for it');
  // Both waits share the openingLoadPolicy ceiling (COMPOSITION_SETTLE_MS=12000 — PR #444's
  // A/B kept the 12 s settle), still bounded by the cook's own remaining window.
  const settleWaits = cook.match(/timeoutMs: Math\.min\(loadPolicy\.compositionSettleMs, remainingMs\(\)\),\s*yieldToMain: yieldAndFlushLiveSectorGpu/g);
  assert.equal(settleWaits && settleWaits.length, 2, 'settle and upgrade-idle waits share the policy ceiling');
  // PR #218 moved the stale-material settle onto the sliced lane: its cap is a
  // deadlineMs argument and, in the loading shell, the yield is the createSlicedYield twin (it takes a frame
  // budget so stragglers share frames; the jump shell keeps the plain flush-per-item yield).
  assert.match(cook, /deadlineMs: Math\.min\(6000, remainingMs\(\)\)/);
  assert.match(cook, /\(state\.mode === 'loading' \|\| state\.render\?\.flightVeilHoldsSim === true\)\s*\?\s*createSlicedYield\(yieldAndFlushLiveSectorGpu, \{[\s\S]*?\}\)\s*:\s*yieldAndFlushLiveSectorGpu/);
});
