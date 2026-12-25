import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ADMISSION_SLICE_MIN_ITEMS,
  ADMISSION_SLICE_TARGET_MS,
  admissionSliceOverHardLimit,
  shouldContinueAdmissionSlice,
  shouldStartHeavyAdmission,
  shouldStartHeavyAdmissionEventually,
  HEAVY_ADMISSION_EVENTUAL_SKIP,
  shouldStartWorkAfterLatePresent,
} from '../src/render/admissionSliceBudget.js';

test('always admits the first item, then stops once the target milliseconds are spent', () => {
  assert.equal(ADMISSION_SLICE_MIN_ITEMS, 1);
  assert.equal(shouldContinueAdmissionSlice({
    startedAtMs: 0,
    nowMs: 10,
    itemsDone: 0,
    targetMs: ADMISSION_SLICE_TARGET_MS,
  }), true);
  assert.equal(shouldContinueAdmissionSlice({
    startedAtMs: 0,
    nowMs: ADMISSION_SLICE_TARGET_MS + 0.5,
    itemsDone: 1,
    targetMs: ADMISSION_SLICE_TARGET_MS,
  }), false);
  assert.equal(shouldContinueAdmissionSlice({
    startedAtMs: 0,
    nowMs: 1,
    itemsDone: 1,
    targetMs: ADMISSION_SLICE_TARGET_MS,
  }), true);
});

test('loading Infinity budget never time-slices', () => {
  assert.equal(shouldContinueAdmissionSlice({
    unlimited: true,
    startedAtMs: 0,
    nowMs: 50,
    itemsDone: 8,
  }), true);
  assert.equal(shouldContinueAdmissionSlice({
    buildBudget: Infinity,
    startedAtMs: 0,
    nowMs: 50,
    itemsDone: 8,
  }), true);
});

test('finite loading drain is clocked so New Game can leave gpu-resources', () => {
  assert.equal(shouldContinueAdmissionSlice({
    buildBudget: 6,
    startedAtMs: 0,
    nowMs: 50,
    itemsDone: 8,
    targetMs: ADMISSION_SLICE_TARGET_MS,
  }), false);
});

test('live-sector cook drains meshes in yielded slices, not an Infinity block', async () => {
  const { readFile } = await import('node:fs/promises');
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /drainMeshBuildsBehindShell/);
  assert.match(renderer, /await drainMeshBuildsBehindShell\(\)/);
  assert.match(renderer, /_drainMeshBuildQueue\(1\)/);
  // a8036cfb26 ("overlap a single cook") removed the separate 6000 ms cook deadline, the
  // cookOverBudget() break guard, the openingRoots cohort and the 'loading-budget' skip
  // reason; e4d04cba4e then gave the single survival cook a 120000 ms deadline (a shorter
  // internal deadline truncated program links into the round) with a 60000 ms mesh-drain
  // floor. Those removed-mechanism assertions are gone; the live equivalents are pinned here.
  assert.doesNotMatch(renderer, /PREPARE_BUDGET_MS|openingGateBudgetMs/);
  assert.match(renderer, /deadlineMs: 120000/);
  assert.match(renderer, /await drainMeshBuildsBehindShell\(60000\)/);
  assert.match(renderer, /holdLeftoverFx: true/);
  assert.match(renderer, /deadlineMs: 8000/);
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /waitForOpeningFirstPictureWithSingleOwnerRetry\(state, \{/);
  assert.doesNotMatch(main, /openingGateBudgetMs|INITIAL_AUTHORED_VISUAL_TIMEOUT_MS/);
  assert.doesNotMatch(main, /void waitForRenderPipelineWarmup|void cook\.catch/);
  assert.match(renderer, /beginOpeningLoadingAdmission/);

});

test('late presents do not start another heavy admission', () => {
  assert.equal(shouldStartHeavyAdmission(16.7), true);
  assert.equal(shouldStartHeavyAdmission(21), true);
  assert.equal(shouldStartHeavyAdmission(33.3), false);
  assert.equal(shouldStartHeavyAdmission(undefined), true);
});

test('a deferred work item can resume while heavy mesh builds remain gated', () => {
  assert.equal(shouldStartWorkAfterLatePresent(33.3, false), false);
  assert.equal(shouldStartWorkAfterLatePresent(33.3, true), true);
  assert.equal(shouldStartHeavyAdmission(33.3), false);
});

test('sustained late presents still start one heavy item after several skips', () => {
  let skipped = 0;
  for (let i = 0; i < HEAVY_ADMISSION_EVENTUAL_SKIP - 1; i++) {
    const gate = shouldStartHeavyAdmissionEventually(33.3, skipped);
    assert.equal(gate.start, false);
    skipped = gate.skippedCount;
  }
  const released = shouldStartHeavyAdmissionEventually(33.3, skipped);
  assert.equal(released.start, true);
  assert.equal(released.skippedCount, 0);
  const recovered = shouldStartHeavyAdmissionEventually(16.7, 2);
  assert.equal(recovered.start, true);
  assert.equal(recovered.skippedCount, 0);
});

test('live drain and upgrade consult the late-present gate', async () => {
  const { readFile } = await import('node:fs/promises');
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const parts = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
  assert.match(renderer, /shouldStartHeavyAdmissionEventually\(/);
  assert.match(renderer, /_meshBuildLateSkips/);
  assert.match(parts, /shouldStartHeavyAdmissionEventually\(/);
});

test('the upgrade queue admits on a fixed per-frame slice, not on how late the last present was', async () => {
  // Owner rule: nothing reacts to frame time at runtime. The pick starts whenever this frame's
  // forced wallet has room; a slow present no longer skips a streak of picks.
  const { readFile } = await import('node:fs/promises');
  const parts = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
  const start = parts.indexOf('function admitNextUpgradeJob(state');
  assert.ok(start > 0);
  const block = parts.slice(start, parts.indexOf('state.jobs.sort(', start));
  assert.doesNotMatch(block, /shouldStartHeavyAdmissionEventually\(|lastPresentDtMs|lateSkips/);
  assert.match(block, /forcedFrameSpend\(\) >= FORCED_FRAME_BUDGET_MS/);
});

test('the loading-shell mesh-build drain bypasses the late-present gate', async () => {
  // The gate protects frames the player watches; under the shell every "present" is the
  // spinner on a contended host, so it read >22 ms and refused 56 consecutive drain passes —
  // live.meshBuilds1 logged 4.4 s / 0 built on the Crucible launch while the queue sat
  // unbuildable anyway. Loading mode must skip the gate entirely.
  const { readFile } = await import('node:fs/promises');
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  // 6871c9ed36 split the drain into a sync wrapper plus the stepped generator twin
  // (*_drainMeshBuildQueueSteps) that carries the gate; the wrapper delegates to it.
  const drainDef = renderer.indexOf('*_drainMeshBuildQueueSteps(buildBudget');
  assert.ok(drainDef > 0, 'the method definition, not a call site');
  const block = renderer.slice(drainDef, drainDef + 12000);
  assert.match(block, /mode\) === 'loading'/,
    'the gate checks for loading mode');
  assert.match(block, /!loadingDrain/,
    'the late-present gate is bypassed while the shell owns the picture');
  // The flight path keeps the gate: the predicate still gates non-loading drains.
  assert.match(block, /shouldStartHeavyAdmissionEventually\(/);
});

test('hard-limit helper flags slices that already blew the hitch ceiling', () => {
  assert.equal(admissionSliceOverHardLimit({
    startedAtMs: 0,
    nowMs: 7,
    hardMs: 8,
  }), false);
  assert.equal(admissionSliceOverHardLimit({
    startedAtMs: 0,
    nowMs: 9,
    hardMs: 8,
  }), true);
});

test('a steady slow host is not late against its own baseline, a spike still is', () => {
  assert.equal(shouldStartHeavyAdmission(60, 22, 55), true);
  assert.equal(shouldStartHeavyAdmission(150, 22, 55), false);
  assert.equal(shouldStartHeavyAdmission(30, 22, null), false);
});
