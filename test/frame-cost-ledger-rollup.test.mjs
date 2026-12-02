import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { rollupFrameCostLedger } from '../scripts/lib/frameCostLedgerRollup.mjs';

const durationMs = 120_000;
const size = { width: 1280, height: 720 };
const gpu = 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)';

function nativeReport(id, p50, variant = null) {
  const settings = {
    resolution: 720, qualityPreset: 'medium', qualityMode: 'manual', frameCap: 60,
    drawingBuffer: { ...size }, worldRaster: { ...size, path: variant === 'post0' ? 'straight' : 'bloom' },
  };
  const pass = {
    target: 'bright', width: 640, height: 360, format: 1023, type: 1016,
    internalFormat: null, purpose: 'screen-space', draws: 1,
  };
  const row = {
    drawCalls: id * 2, triangles: 26000, textureBinds: 7, renderTargetSwitches: 5,
    passes: [pass], shadowBodies: 0, visibleLightsByKind: { DirectionalLight: 1 }, wave: 1,
  };
  return {
    ok: true, sourceRoot: true, chromiumHardware: true, chromiumSoftware: false, runtime: 'chromium',
    webRoot: 'SpaceFace', scope: variant ? 'flight-cadence-ablation' : 'swarm-cadence',
    resolutionEvidence: { requestedViewportCss: { ...size } },
    results: [{ name: 'CHROMIUM_HARDWARE', pass: true, detail: gpu }],
    flightCadencePlan: { requestedMs: durationMs, probeBudgetMs: 295_000, baselineEligible: !variant },
    ...(variant ? { ablation: variant === 'footage0' ? {
      variant, activation: { status: 'disabled', checks: [{ phase: 'SWARM-cadence', disabled: true }] },
      restore: { status: 'disposable-page' },
    } : {
      variant, doors: { SWARM: { activation: { status: 'active', variant, affected: 1 }, restore: { status: 'restored' } } },
    } } : {}),
    flightCadenceEvidence: { SWARM: {
      status: 'captured', sameFlight: true, interruption: null, overflow: false, witnessReplaced: false,
      timeOriginMs: id * 200_000, startedAtMs: 2_000, endedAtMs: 122_000,
      requestedMs: durationMs, measuredMs: durationMs, submits: 4001,
      arenaId: 'helios_core', startRound: 1, endRound: 1, fixed720Balanced: true,
      startSettings: structuredClone(settings), endSettings: structuredClone(settings),
      intervalMs: { count: 4000, p50, p95: p50 + 4, p99: p50 + 8, max: p50 + 15 },
      callbackWork: { count: 4010, p50: id, p95: id + 4, p99: id + 8 },
      attributionTruncated: { frames: false, replies: false },
      authoritativeWorker: { completeStepSamples: 7100, completeStepMsP95: id + 6, timingWindowTruncated: 0 },
      frameLedger: { status: 'captured', frames: 2, rows: [row, { ...row, drawCalls: row.drawCalls + 2 }] },
      frameScaleAt100Wu: 120,
    } },
  };
}

function referenceReports() {
  return [nativeReport(1, 38), nativeReport(2, 30), nativeReport(3, 35)];
}

test('three matched native windows publish median-of-run timing and separate per-pass evidence', () => {
  const reports = referenceReports();
  const snapshot = structuredClone(reports);
  const ledger = rollupFrameCostLedger({ baselines: reports });
  assert.equal(ledger.baseline.status, 'comparable');
  assert.deepEqual(ledger.baseline.median, {
    intervalMs: { p50: 35, p95: 39, p99: 43 },
    callbackWorkMs: { p50: 2, p95: 6 },
    completeStepMsP95: 8,
  });
  const diagnostics = ledger.baseline.diagnostics;
  assert.equal(diagnostics.countersPerPicture.drawCalls, 5);
  assert.equal(diagnostics.countersPerPicture.screenSpacePasses, 1);
  assert.equal(diagnostics.countersPerPicture.shadowBodies, 0);
  assert.equal(diagnostics.countersPerPicture.programSwitches, null);
  assert.equal(diagnostics.gpuPassTiming, null);
  assert.equal(diagnostics.keptOutsideCadenceWindow, true);
  assert.deepEqual(diagnostics.passesAndCountersByRun[0].rows[0].passes[0], {
    target: 'bright', width: 640, height: 360, format: 1023, type: 1016,
    internalFormat: null, purpose: 'screen-space', draws: 1,
  });
  assert.deepEqual(reports, snapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(ledger)), ledger);
});

test('short, duplicate, mismatched, interrupted and ablated windows cannot provide a baseline', () => {
  const cases = [
    ['exactly-three-baselines-required', reports => reports.pop()],
    ['duplicate-baseline-window', reports => { reports[2] = structuredClone(reports[0]); }],
    ['unmatched-baselines', reports => { reports[2].flightCadenceEvidence.SWARM.endRound = 2; }],
    ['unmatched-baselines', reports => { reports[2].results[0].detail += ' (driver changed)'; }],
    ['ineligible-baseline', reports => { reports[2].flightCadenceEvidence.SWARM.measuredMs = 119_999; }],
    ['ineligible-baseline', reports => { reports[2].flightCadenceEvidence.SWARM.interruption = 'page-blurred'; }],
    ['ineligible-baseline', reports => { reports[2].flightCadenceEvidence.SWARM.authoritativeWorker.timingWindowTruncated = 1; }],
    ['ineligible-baseline', reports => { reports[2].ablation = { variant: 'post0' }; }],
  ];
  for (const [reason, change] of cases) {
    const reports = referenceReports();
    change(reports);
    assert.deepEqual(rollupFrameCostLedger({ baselines: reports }).baseline, {
      status: 'incomplete', reason, median: null, diagnostics: null,
    });
  }
});

test('a partial census preserves its observations without creating matched structural medians', () => {
  const reports = referenceReports();
  const census = reports[1].flightCadenceEvidence.SWARM.frameLedger;
  census.status = 'partial';
  census.rows.pop();
  const { baseline } = rollupFrameCostLedger({ baselines: reports });
  assert.equal(baseline.status, 'comparable');
  assert.equal(baseline.diagnostics.countersPerPicture.drawCalls, null);
  assert.deepEqual(baseline.diagnostics.passesAndCountersByRun[1], census);
});

test('each ablation publishes one matched p50 delta and keeps absent or incompatible variants missing', () => {
  const baselines = referenceReports();
  const post = nativeReport(6, 19, 'post0');
  const footage = nativeReport(7, 36, 'footage0');
  const differentRound = nativeReport(8, 19, 'world0');
  differentRound.flightCadenceEvidence.SWARM.endRound = 2;
  const unrestored = nativeReport(9, 13, 'lights1');
  delete unrestored.ablation.doors.SWARM.restore;
  const hud = nativeReport(10, 33, 'hud0');
  const { ablations } = rollupFrameCostLedger({
    baselines, ablations: [post, footage, differentRound, unrestored, hud, structuredClone(hud)],
  });
  assert.equal(ablations.post0.status, 'comparable');
  assert.equal(ablations.post0.intervalP50DeltaMs, -16);
  assert.equal(ablations.footage0.intervalP50DeltaMs, 1);
  assert.deepEqual(Object.keys(ablations), ['hud0', 'post0', 'shadow0', 'world0', 'lights1', 'footage0']);
  for (const [variant, reason] of [['hud0', 'one-variant-report-required'], ['shadow0', 'no-variant-report'],
    ['world0', 'unmatched-variant'], ['lights1', 'ineligible-variant']]) {
    assert.deepEqual(ablations[variant], { status: 'missing', reason, intervalP50DeltaMs: null });
  }
  const withoutBaseline = rollupFrameCostLedger({ ablations: [post] });
  assert.equal(withoutBaseline.ablations.post0.reason, 'matched-baseline-unavailable');
  assert.equal(withoutBaseline.ablations.post0.intervalP50DeltaMs, null);
  assert.equal('pass' in ablations.post0, false);
});

test('the CLI reads explicitly supplied report paths and writes the ledger to stdout or a file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'frame-cost-ledger-'));
  const outDir = join(dir, 'stage 0');
  const out = join(outDir, 'ledger.json');
  const inputs = [];
  t.after(() => {
    rmSync(out, { force: true });
    if (existsSync(outDir)) rmdirSync(outDir);
    for (const path of inputs) rmSync(path, { force: true });
    rmdirSync(dir);
  });
  const script = fileURLToPath(new URL('../scripts/lib/frameCostLedgerRollup.mjs', import.meta.url));
  const writeInputs = (flag, reports) => reports.flatMap((report, index) => {
    const path = join(dir, `${flag} run ${index + 1}.json`);
    inputs.push(path);
    writeFileSync(path, JSON.stringify(report));
    return [`--${flag}`, path];
  });
  const run = args => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const baselines = referenceReports();
  const baselineArgs = writeInputs('baseline', baselines);
  const stdout = run(baselineArgs);
  assert.equal(stdout.status, 0, stdout.stderr);
  assert.deepEqual(JSON.parse(stdout.stdout), rollupFrameCostLedger({ baselines }));

  const ablations = ['hud0', 'post0', 'shadow0', 'world0', 'lights1', 'footage0']
    .map((variant, index) => nativeReport(index + 4, 20 + index, variant));
  const file = run([...baselineArgs, ...writeInputs('ablation', ablations), '--out', out]);
  assert.equal(file.status, 0, file.stderr);
  assert.equal(file.stdout, '');
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), rollupFrameCostLedger({ baselines, ablations }));
});
