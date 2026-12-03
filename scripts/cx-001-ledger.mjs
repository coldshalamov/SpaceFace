#!/usr/bin/env node
// CX-001 stage 0: read the accepted-picture ledger out of ordinary 1280x720 Swarm captures and
// write one file with the full-window runs, the frame-truth runs, their medians, the six ablation
// deltas and the plan targets.
//
// `--windows` are ordinary `--flight-cadence=120` captures (the picture-interval contract).
// `--runs` are the same route with `--frame-ledger` (the CPU split and per-picture counts), read
// on the live fight before the timed window. Both are needed because profiling perturbs the
// parked pilot's input tap and changes how long the fight survives.
//
//   node scripts/cx-001-ledger.mjs --windows=a,b,c --runs=d,e,f \
//     --ablations=control:a,hud0:g,... --out=.devshots/codex/CX-001/ledger.json
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ args: process.argv.slice(2), options: {
  runs: { type: 'string' },
  windows: { type: 'string' },
  ablations: { type: 'string' },
  out: { type: 'string' },
  help: { type: 'boolean' },
} });
if (values.help || !values.runs) {
  console.log('Usage: node scripts/cx-001-ledger.mjs --runs=ledgerLabel1,ledgerLabel2,ledgerLabel3'
    + ' [--windows=windowLabel1,windowLabel2,windowLabel3] [--ablations=control:label,hud0:label,...] [--out=path]');
  console.log('  Reads .devshots/play-route/<label>/report.json from CX-001 flight-cadence captures.');
  process.exit(values.help ? 0 : 1);
}

const OUT = path.resolve(ROOT, values.out ?? '.devshots/codex/CX-001/ledger.json');
const round = (value, digits = 2) => Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null;
const median = (list) => {
  const sorted = list.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const medianOf = (list, read) => median(list.map(read));
const range = (list, read) => {
  const values = list.map(read).filter(Number.isFinite);
  return values.length ? [Math.min(...values), Math.max(...values)] : [null, null];
};

function readReport(label) {
  const file = path.join(ROOT, '.devshots', 'play-route', label, 'report.json');
  if (!existsSync(file)) throw new Error(`Missing report for ${label}: ${path.relative(ROOT, file)}`);
  return { label, file: path.relative(ROOT, file).replace(/\\/g, '/'), report: JSON.parse(readFileSync(file, 'utf8')) };
}

function extract({ label, file, report }) {
  const cadence = report.flightCadenceEvidence?.SWARM ?? null;
  const ledger = cadence?.frameLedger ?? null;
  const group = (name) => cadence?.frameGroups?.find(row => row.group === name) ?? null;
  const rejects = (report.results ?? []).filter(row => row.pass === false).map(row => `${row.name}: ${row.detail}`);
  return {
    label,
    report: file,
    ok: report.ok === true && rejects.length === 0,
    rejects,
    scope: report.scope ?? null,
    gpu: (report.results ?? []).find(row => row.name === 'CHROMIUM_HARDWARE')?.detail ?? null,
    cadence: cadence ? {
      status: cadence.status,
      interruption: cadence.interruption ?? null,
      measuredMs: cadence.measuredMs,
      liveMs: Number.isFinite(cadence.measuredMs)
        ? Math.round(cadence.measuredMs - (cadence.leadingWaitMs || 0) - (cadence.trailingWaitMs || 0)) : null,
      fixed720Balanced: cadence.fixed720Balanced,
      arenaId: cadence.arenaId ?? null,
      startRound: cadence.startRound ?? null,
      endRound: cadence.endRound ?? null,
      submits: cadence.submits,
      fpsFromP50: cadence.intervalMs?.p50 ? round(1000 / cadence.intervalMs.p50, 1) : null,
      intervalMs: cadence.intervalMs ?? null,
      pictureAgeAtSubmitMs: cadence.pictureAgeAtSubmitMs ?? null,
      callbackWork: cadence.callbackWork ?? null,
      browserCallback: cadence.browserCallback ?? null,
      renderPrepareMs: group('renderPrepareMs'),
      renderDrawMs: group('renderDrawMs'),
      renderPostMs: group('renderPostMs'),
      vfxMs: group('vfxMs'),
      uiMs: group('uiMs'),
      feelMs: group('feelMs'),
      worker: cadence.authoritativeWorker ? {
        completeStepSamples: cadence.authoritativeWorker.completeStepSamples,
        completeStepMsP50: cadence.authoritativeWorker.completeStepMsP50,
        completeStepMsP95: cadence.authoritativeWorker.completeStepMsP95,
        completeStepMsP99: cadence.authoritativeWorker.completeStepMsP99,
        completeStepBudgetMs: cadence.authoritativeWorker.completeStepBudgetMs,
        completeStepOverBudget: cadence.authoritativeWorker.completeStepOverBudget,
        timingWindowTruncated: cadence.authoritativeWorker.timingWindowTruncated,
      } : null,
    } : null,
    ledger: ledger ? {
      status: ledger.status,
      reason: ledger.reason ?? null,
      drawCpu: ledger.drawCpu ?? null,
      counts: ledger.counts ?? null,
      lightsInPerPixelLoop: ledger.lightsInPerPixelLoop ?? null,
      visibleLightsByKind: ledger.visibleLightsByKind ?? null,
      passes: ledger.passes ?? null,
      fullscreenPasses: ledger.fullscreenPasses ?? null,
      screensOfPixelsPerPicture: ledger.screensOfPixelsPerPicture ?? null,
      worldPassGpuMs: ledger.worldPassGpuMs ?? null,
      gpuTiming: ledger.gpuTiming ?? null,
      runtime: ledger.runtime ?? null,
      wave: ledger.wave ?? null,
      entities: ledger.entities ?? null,
      ships: ledger.ships ?? null,
    } : null,
    ablation: report.ablation ?? null,
    command: [
      'node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --chromium-hardware',
      `--flight-cadence=${Math.round((report.flightCadencePlan?.requestedMs ?? 120000) / 1000)}`,
      report.flightCadencePlan?.frameLedger ? '--frame-ledger' : null,
      report.ablation?.variant ? `--sfx=${report.ablation.variant}` : null,
      `--label=${label}`,
    ].filter(Boolean).join(' '),
  };
}

const labels = (text) => (text ?? '').split(',').map(part => part.trim()).filter(Boolean);
const windowRuns = (values.windows ? labels(values.windows) : labels(values.runs)).map(label => extract(readReport(label)));
const frameRuns = labels(values.runs).map(label => extract(readReport(label)));
for (const run of [...windowRuns, ...frameRuns]) {
  if (!run.cadence?.intervalMs) throw new Error(`${run.label} recorded no cadence interval (${run.cadence?.status ?? 'missing'})`);
}
for (const run of frameRuns) {
  if (run.ledger?.status !== 'captured') throw new Error(`${run.label} recorded no frame ledger (${run.ledger?.status ?? 'missing'})`);
}

const bucketNames = ['sceneWalkAndSort', 'drawReadinessGuard', 'programAndUniforms', 'drawSubmission', 'shadowPass', 'postPasses', 'other'];
const groups = ['renderPrepareMs', 'renderDrawMs', 'renderPostMs', 'vfxMs', 'uiMs', 'feelMs'];

const windowMedian = {
  requestedMs: 120000,
  captured: windowRuns.filter(run => run.cadence.status === 'captured').length,
  runs: windowRuns.length,
  liveMs: Math.round(medianOf(windowRuns, run => run.cadence.liveMs)),
  statuses: windowRuns.map(run => ({ label: run.label, status: run.cadence.status,
    interruption: run.cadence.interruption, liveMs: run.cadence.liveMs,
    startRound: run.cadence.startRound, endRound: run.cadence.endRound })),
  intervalMs: {
    p50: round(medianOf(windowRuns, run => run.cadence.intervalMs.p50)),
    p95: round(medianOf(windowRuns, run => run.cadence.intervalMs.p95)),
    p99: round(medianOf(windowRuns, run => run.cadence.intervalMs.p99)),
    max: round(medianOf(windowRuns, run => run.cadence.intervalMs.max)),
  },
  fpsFromP50: round(medianOf(windowRuns, run => run.cadence.fpsFromP50), 1),
  callbackWork: {
    p50: round(medianOf(windowRuns, run => run.cadence.callbackWork?.p50)),
    p95: round(medianOf(windowRuns, run => run.cadence.callbackWork?.p95)),
    p99: round(medianOf(windowRuns, run => run.cadence.callbackWork?.p99)),
  },
  frameGroups: Object.fromEntries(groups.map(name => [name, {
    p50: round(medianOf(windowRuns, run => run.cadence[name]?.p50)),
    p95: round(medianOf(windowRuns, run => run.cadence[name]?.p95)),
  }])),
  workerStepMs: {
    p50: round(medianOf(windowRuns, run => run.cadence.worker?.completeStepMsP50)),
    p95: round(medianOf(windowRuns, run => run.cadence.worker?.completeStepMsP95)),
    p99: round(medianOf(windowRuns, run => run.cadence.worker?.completeStepMsP99)),
  },
};

const frameMedian = {
  runs: frameRuns.length,
  liveMs: Math.round(medianOf(frameRuns, run => run.cadence.liveMs)),
  statuses: frameRuns.map(run => ({ label: run.label, status: run.cadence.status,
    interruption: run.cadence.interruption, liveMs: run.cadence.liveMs,
    wave: run.ledger?.wave, entities: run.ledger?.entities, ships: run.ledger?.ships })),
  drawCalls: round(medianOf(frameRuns, run => run.ledger?.counts?.drawCalls?.median)),
  drawCallsRange: range(frameRuns, run => run.ledger?.counts?.drawCalls?.median),
  triangles: round(medianOf(frameRuns, run => run.ledger?.counts?.triangles?.median)),
  trianglesRange: range(frameRuns, run => run.ledger?.counts?.triangles?.median),
  programSwitches: round(medianOf(frameRuns, run => run.ledger?.counts?.programSwitches?.median)),
  textureBinds: round(medianOf(frameRuns, run => run.ledger?.counts?.textureBinds?.median)),
  framebufferBinds: round(medianOf(frameRuns, run => run.ledger?.counts?.framebufferBinds?.median)),
  renderTargetSwitches: round(medianOf(frameRuns, run => run.ledger?.counts?.renderTargetSwitches?.median)),
  shadowBodies: round(medianOf(frameRuns, run => run.ledger?.counts?.shadowBodies?.median)),
  programs: round(medianOf(frameRuns, run => run.ledger?.counts?.programs)),
  visibleLights: round(medianOf(frameRuns, run => run.ledger?.lightsInPerPixelLoop?.estimate)),
  visibleLightsRange: range(frameRuns, run => run.ledger?.lightsInPerPixelLoop?.estimate),
  visibleLightsByKind: [...new Set(frameRuns.flatMap(run => Object.keys(run.ledger?.visibleLightsByKind ?? {})))].sort()
    .reduce((all, kind) => ({ ...all, [kind]: medianOf(frameRuns, run => run.ledger?.visibleLightsByKind?.[kind]) }), {}),
  worldPassGpuMs: round(medianOf(frameRuns, run => run.ledger?.worldPassGpuMs)),
  worldPassGpuMsRange: range(frameRuns, run => run.ledger?.worldPassGpuMs),
  gpuTimingStatus: frameRuns.map(run => run.ledger?.gpuTiming?.status ?? 'missing'),
  screensOfPixelsPerPicture: round(medianOf(frameRuns, run => run.ledger?.screensOfPixelsPerPicture)),
  fullscreenPasses: (() => {
    const merged = new Map();
    for (const run of frameRuns) for (const pass of run.ledger?.fullscreenPasses ?? []) {
      const key = `${pass.material}|${pass.target}|${pass.width}x${pass.height}|${pass.format}/${pass.type}`;
      if (!merged.has(key)) merged.set(key, { material: pass.material, target: pass.target, width: pass.width,
        height: pass.height, format: pass.format, type: pass.type, counts: [] });
      merged.get(key).counts.push(pass.passesPerPicture);
    }
    return [...merged.values()].map(pass => ({ material: pass.material, target: pass.target,
      width: pass.width, height: pass.height, format: pass.format, type: pass.type,
      passesPerPicture: median(pass.counts) }))
      .sort((a, b) => (b.width * b.height) - (a.width * a.height));
  })(),
  drawCpuMsPerPicture: Object.fromEntries(bucketNames.map(name => [name,
    round(medianOf(frameRuns, run => run.ledger?.drawCpu?.buckets?.[name]?.msPerPicture))])),
  drawCpuShare: Object.fromEntries(bucketNames.map(name => {
    const total = medianOf(frameRuns, run => run.ledger?.drawCpu?.drawNestedMsPerPicture);
    const value = medianOf(frameRuns, run => run.ledger?.drawCpu?.buckets?.[name]?.msPerPicture);
    return [name, total > 0 && Number.isFinite(value) ? round(value / total * 100, 1) : null];
  })),
  drawNestedMsPerPicture: round(medianOf(frameRuns, run => run.ledger?.drawCpu?.drawNestedMsPerPicture)),
  profilePicturesPerSecond: round(medianOf(frameRuns, run => run.ledger?.drawCpu?.picturesPerSecond), 1),
};

const targets = {
  intervalMsP50: { target: 16.7, value: windowMedian.intervalMs.p50 },
  intervalMsP95: { target: 18, value: windowMedian.intervalMs.p95 },
  intervalMsP99: { target: 33.4, value: windowMedian.intervalMs.p99 },
  callbackWorkP50: { target: 9, value: windowMedian.callbackWork.p50 },
  callbackWorkP95: { target: 12, value: windowMedian.callbackWork.p95 },
  workerStepP95: { target: 8, value: windowMedian.workerStepMs.p95 },
  floorFps: { target: 30, value: windowMedian.fpsFromP50 },
  renderPrepareMsP50: { target: 2, value: windowMedian.frameGroups.renderPrepareMs.p50, stage: 6 },
  uiMsP50: { target: 1, value: windowMedian.frameGroups.uiMs.p50, stage: 7 },
  drawsRound1: { target: 60, value: frameMedian.drawCalls, stage: 2 },
  screensOfPixels: { target: 2.5, value: frameMedian.screensOfPixelsPerPicture, stage: 3 },
  lightsInPerPixelLoop: { target: 4, value: frameMedian.visibleLights, stage: 4 },
};
for (const row of Object.values(targets)) {
  row.pass = Number.isFinite(row.value) && (row.target === 30 ? row.value >= row.target : row.value <= row.target);
}

const ablationRuns = [];
if (values.ablations) {
  for (const pair of labels(values.ablations)) {
    const [variant, label] = pair.split(':');
    if (!variant || !label) throw new Error(`Use variant:label for ${pair}`);
    ablationRuns.push({ ...extract(readReport(label)), variant });
  }
}
const control = ablationRuns.find(row => row.variant === 'control') ?? null;
const controlCadence = control?.cadence ?? windowRuns[0].cadence;
const controlInterval = controlCadence.intervalMs;
const ablations = Object.fromEntries(ablationRuns.map(row => [row.variant, {
  label: row.label,
  report: row.report,
  cadenceStatus: row.cadence?.status ?? null,
  activation: row.ablation?.doors?.SWARM?.activation ?? row.ablation?.activation ?? null,
  restore: row.ablation?.doors?.SWARM?.restore ?? row.ablation?.restore ?? null,
  rounds: [row.cadence?.startRound ?? null, row.cadence?.endRound ?? null],
  liveMs: row.cadence?.liveMs ?? null,
  intervalMs: row.cadence?.intervalMs ?? null,
  fpsFromP50: row.cadence?.fpsFromP50 ?? null,
  callbackWorkP50: round(row.cadence?.callbackWork?.p50),
  deltaIntervalMs: {
    p50: round((row.cadence?.intervalMs?.p50 ?? NaN) - controlInterval.p50),
    p95: round((row.cadence?.intervalMs?.p95 ?? NaN) - controlInterval.p95),
    p99: round((row.cadence?.intervalMs?.p99 ?? NaN) - controlInterval.p99),
  },
  deltaFps: round((row.cadence?.fpsFromP50 ?? NaN) - controlCadence.fpsFromP50, 1),
  note: row.cadence?.status !== 'captured' ? `${row.cadence?.interruption ?? row.cadence?.status} at ${round((row.cadence?.liveMs ?? 0) / 1000, 1)} s live`
    : !row.cadence?.fixed720Balanced ? 'not the fixed 1280x720 Balanced profile' : null,
}]));
for (const [variant, target] of [['world0', 1.5], ['post0', 2], ['shadow0', 0.5], ['lights1', 0.5]]) {
  const row = ablations[variant];
  const readable = Boolean(row) && row.cadenceStatus === 'captured';
  const value = row ? Math.abs(row.deltaIntervalMs.p50) : null;
  targets[`${variant}DeltaMsP50`] = { target, value, readable,
    reason: readable ? null : (row?.note ?? 'ablation not run'),
    pass: readable && Number.isFinite(value) && value <= target,
    stage: variant === 'world0' ? 1 : variant === 'post0' ? 3 : 4 };
}

const ledger = {
  plan: 'CX-001 stage 0 - the ledger',
  generatedAt: new Date().toISOString(),
  machine: windowRuns[0].gpu,
  windowRuns,
  frameRuns,
  windowMedian,
  frameMedian,
  targets,
  ablationControl: control ? { label: control.label, intervalMs: controlInterval } : { labels: windowRuns.map(run => run.label), intervalMs: controlInterval },
  ablations,
  notes: [
    'windowRuns are ordinary 120 s captures; frameRuns are the same route with --frame-ledger (profile + census read before the timed window).',
    'Profiling perturbs the parked pilot input tap enough to change how long the fight survives; that is why the two sets are separate.',
    'worldPassGpuMs is a WebGL render-pass timer; on this context it includes nested shadow work.',
  ],
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(ledger, null, 1) + '\n');

const fmt = (value) => Number.isFinite(value) ? String(value) : '—';
console.log(`CX-001 ledger -> ${path.relative(ROOT, OUT).replace(/\\/g, '/')}`);
console.log(`\nWindow runs: ${windowMedian.captured}/${windowMedian.runs} captured the full 120 s; live median ${(windowMedian.liveMs / 1000).toFixed(1)} s`);
for (const row of windowMedian.statuses) {
  console.log(`  ${row.label}: ${row.status}${row.interruption ? ` (${row.interruption})` : ''}, ${(row.liveMs / 1000).toFixed(1)} s live, rounds ${row.startRound}–${row.endRound}`);
}
console.log('\n| Window run | p50 | p95 | p99 | fps | callback p50 | callback p95 | draw | prepare | ui | worker p95 |');
console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const run of windowRuns) {
  const c = run.cadence;
  console.log(`| ${run.label} | ${round(c.intervalMs.p50)} | ${round(c.intervalMs.p95)} | ${round(c.intervalMs.p99)} | ${c.fpsFromP50} | `
    + `${round(c.callbackWork?.p50)} | ${round(c.callbackWork?.p95)} | ${round(c.renderDrawMs?.p50)} | ${round(c.renderPrepareMs?.p50)} | `
    + `${round(c.uiMs?.p50)} | ${round(c.worker?.completeStepMsP95)} |`);
}
console.log(`| **median** | ${fmt(windowMedian.intervalMs.p50)} | ${fmt(windowMedian.intervalMs.p95)} | ${fmt(windowMedian.intervalMs.p99)} | ${fmt(windowMedian.fpsFromP50)} | `
  + `${fmt(windowMedian.callbackWork.p50)} | ${fmt(windowMedian.callbackWork.p95)} | ${fmt(windowMedian.frameGroups.renderDrawMs.p50)} | `
  + `${fmt(windowMedian.frameGroups.renderPrepareMs.p50)} | ${fmt(windowMedian.frameGroups.uiMs.p50)} | ${fmt(windowMedian.workerStepMs.p95)} |`);

console.log('\nFrame-truth runs (ledger read on the live fight):');
console.log('| Run | live s | wave | entities | draws | tris | lights | world GPU | profile fps |');
console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const run of frameRuns) {
  console.log(`| ${run.label} | ${round((run.cadence.liveMs ?? 0) / 1000, 1)} | ${fmt(run.ledger?.wave)} | ${fmt(run.ledger?.entities)} | `
    + `${fmt(run.ledger?.counts?.drawCalls?.median)} | ${fmt(run.ledger?.counts?.triangles?.median)} | ${fmt(run.ledger?.lightsInPerPixelLoop?.estimate)} | `
    + `${fmt(run.ledger?.worldPassGpuMs)} | ${fmt(run.ledger?.drawCpu?.picturesPerSecond)} |`);
}
console.log(`| **median** | ${round(frameMedian.liveMs / 1000, 1)} | | | ${fmt(frameMedian.drawCalls)} | ${fmt(frameMedian.triangles)} | ${fmt(frameMedian.visibleLights)} | ${fmt(frameMedian.worldPassGpuMs)} | ${fmt(frameMedian.profilePicturesPerSecond)} |`);

console.log('\nTargets:');
for (const [name, row] of Object.entries(targets)) {
  console.log(`  ${row.pass ? 'PASS' : 'FAIL'} ${name}: ${fmt(row.value)} vs ${row.target}${row.readable === false ? ` — NOT READABLE (${row.reason})` : ''}`);
}
console.log('\nDraw CPU split (median of frame-truth runs):');
for (const [name, value] of Object.entries(frameMedian.drawCpuMsPerPicture)) {
  console.log(`  ${name}: ${fmt(value)} ms/picture (${fmt(frameMedian.drawCpuShare[name])}%)`);
}
console.log(`  draw nested total: ${fmt(frameMedian.drawNestedMsPerPicture)} ms/picture`);
console.log(`\nFull-screen passes per picture (median): ${fmt(frameMedian.screensOfPixelsPerPicture)} screens of pixels`);
for (const pass of frameMedian.fullscreenPasses) {
  console.log(`  ${pass.material} -> ${pass.target} ${pass.width}x${pass.height} fmt ${pass.format}/${pass.type} ×${pass.passesPerPicture}`);
}
if (ablationRuns.length) {
  console.log('\nAblations vs control:');
  for (const [variant, row] of Object.entries(ablations)) {
    console.log(`  ${variant}: p50 ${fmt(row.intervalMs?.p50)} (${row.deltaIntervalMs.p50 >= 0 ? '+' : ''}${fmt(row.deltaIntervalMs.p50)} ms), p95 ${fmt(row.intervalMs?.p95)}, fps ${fmt(row.fpsFromP50)} (${fmt(row.deltaFps)}) ${row.note ?? ''}`);
  }
}
