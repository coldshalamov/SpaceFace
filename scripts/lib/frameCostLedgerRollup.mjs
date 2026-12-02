import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const WINDOW_MS = 120_000;
const BASELINE_RUNS = 3;
const VARIANTS = ['hud0', 'post0', 'shadow0', 'world0', 'lights1', 'footage0'];
const COUNTERS = ['drawCalls', 'triangles', 'programSwitches', 'textureBinds',
  'framebufferBinds', 'renderTargetSwitches', 'screenSpacePasses', 'shadowBodies'];

const nonnegative = value => Number.isFinite(value) && value >= 0;
const fixed720 = size => size?.width === 1280 && size.height === 720;

function median(values) {
  if (!values.length || !values.every(nonnegative)) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const center = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[center] : (sorted[center - 1] + sorted[center]) / 2;
}

function hasQuantiles(stats) {
  return Number.isInteger(stats?.count) && stats.count > 0
    && nonnegative(stats.p50) && stats.p50 <= stats.p95 && stats.p95 <= stats.p99
    && Number.isFinite(stats.p99);
}

function readNativeCapture(report) {
  const plan = report?.flightCadencePlan;
  const capture = report?.flightCadenceEvidence?.SWARM;
  const gpu = report?.results?.find(row => row.name === 'CHROMIUM_HARDWARE' && row.pass === true)?.detail;
  if (report?.ok !== true || report.sourceRoot !== true || report.chromiumHardware !== true
    || report.chromiumSoftware !== false || report.runtime !== 'chromium'
    || typeof report.webRoot !== 'string' || !report.webRoot
    || typeof gpu !== 'string' || !/Intel.*0x0*7d45\b/i.test(gpu) || !/D3D11|Direct3D11/i.test(gpu)
    || !fixed720(report.resolutionEvidence?.requestedViewportCss)
    || plan?.requestedMs !== WINDOW_MS || capture?.requestedMs !== WINDOW_MS
    || capture.measuredMs !== WINDOW_MS || capture.status !== 'captured'
    || capture.sameFlight !== true || capture.interruption !== null
    || capture.overflow !== false || capture.witnessReplaced !== false
    || capture.arenaId !== 'helios_core' || capture.startRound !== 1
    || !Number.isInteger(capture.endRound) || capture.endRound < 1 || capture.endRound > 10
    || !nonnegative(capture.startedAtMs) || !Number.isFinite(capture.timeOriginMs)
    || !Number.isFinite(capture.endedAtMs)
    || Math.abs(capture.endedAtMs - capture.startedAtMs - WINDOW_MS) > 0.001
    || !hasQuantiles(capture.intervalMs) || capture.intervalMs.count !== capture.submits - 1
    || !hasQuantiles(capture.callbackWork)
    || capture.attributionTruncated?.frames !== false || capture.attributionTruncated?.replies !== false
    || !(capture.authoritativeWorker?.completeStepSamples > 0)
    || capture.authoritativeWorker.timingWindowTruncated !== 0
    || !nonnegative(capture.authoritativeWorker.completeStepMsP95)) return null;

  const fixedProfile = settings => settings?.resolution === 720 && settings.qualityPreset === 'medium'
    && settings.qualityMode === 'manual' && settings.frameCap === 60 && fixed720(settings.drawingBuffer)
    && fixed720(settings.worldRaster) && ['straight', 'bloom', 'renderGraph'].includes(settings.worldRaster.path);
  if (capture.fixed720Balanced !== true || !fixedProfile(capture.startSettings)
    || !fixedProfile(capture.endSettings) || capture.startSettings.worldRaster.path !== capture.endSettings.worldRaster.path) {
    return null;
  }

  return {
    capture,
    match: {
      webRoot: report.webRoot, gpu, arenaId: capture.arenaId,
      startRound: capture.startRound, endRound: capture.endRound,
      resolution: 720, qualityPreset: 'medium', qualityMode: 'manual', frameCap: 60,
      raster: { width: 1280, height: 720 }, renderPath: capture.startSettings.worldRaster.path,
    },
    window: { timeOriginMs: capture.timeOriginMs, startMs: capture.startedAtMs, endMs: capture.endedAtMs },
  };
}

function sameMatch(reference, candidate, variant) {
  const { renderPath: previous, ...referenceRoute } = reference;
  const { renderPath: next, ...candidateRoute } = candidate;
  return JSON.stringify(referenceRoute) === JSON.stringify(candidateRoute)
    && (variant === 'post0' ? previous !== 'straight' && next === 'straight' : previous === next);
}

function sameWindow(a, b) {
  return a.timeOriginMs === b.timeOriginMs && a.startMs === b.startMs;
}

function reportedAblation(report, variant) {
  const ablation = report.ablation;
  if (variant === 'footage0') {
    return ablation.activation?.status === 'disabled' && ablation.restore?.status === 'disposable-page'
      && ablation.activation.checks?.some(row => row.phase === 'SWARM-cadence' && row.disabled === true);
  }
  const door = ablation.doors?.SWARM;
  return door?.activation?.status === 'active' && door.activation.variant === variant
    && door.activation.affected > 0 && door.restore?.status === 'restored';
}

function ledgerDiagnostics(runs) {
  const source = runs.map(({ capture }) => capture.frameLedger ?? null);
  const counters = Object.fromEntries(COUNTERS.map(field => [field, median(source.map(ledger => {
    if (ledger?.status !== 'captured' || !Array.isArray(ledger.rows)
      || !Number.isInteger(ledger.frames) || ledger.frames !== ledger.rows.length) return null;
    return median(ledger.rows.map(row => field === 'screenSpacePasses'
      ? Array.isArray(row?.passes) ? row.passes.filter(pass => pass.purpose === 'screen-space').length : null
      : row?.[field]));
  }))]));
  return {
    keptOutsideCadenceWindow: true,
    countersPerPicture: counters,
    passesAndCountersByRun: source,
    frameGroupsByRun: runs.map(({ capture }) => capture.frameGroups ?? null),
    frameScaleAt100WuByRun: runs.map(({ capture }) => capture.frameScaleAt100Wu ?? null),
    gpuPassTiming: null,
  };
}

function timingMedians(runs) {
  const stats = (field, percentiles) => Object.fromEntries(percentiles.map(percentile => [
    percentile, median(runs.map(({ capture }) => capture[field][percentile])),
  ]));
  return {
    intervalMs: stats('intervalMs', ['p50', 'p95', 'p99']),
    callbackWorkMs: stats('callbackWork', ['p50', 'p95']),
    completeStepMsP95: median(runs.map(({ capture }) => capture.authoritativeWorker.completeStepMsP95)),
  };
}

/** Roll up already collected source reports. Cadence and ablations are Stage 0 diagnostics. */
export function rollupFrameCostLedger({ baselines = [], ablations = [] } = {}) {
  const native = baselines.map(report => report?.scope === 'swarm-cadence' && !report.ablation
    && report.flightCadencePlan?.baselineEligible === true ? readNativeCapture(report) : null);
  const reference = native[0]?.match;
  const reason = native.length !== BASELINE_RUNS ? 'exactly-three-baselines-required'
    : native.includes(null) ? 'ineligible-baseline'
      : native.some(run => !sameMatch(reference, run.match)) ? 'unmatched-baselines'
        : native.some((run, index) => native.slice(0, index).some(prior => sameWindow(run.window, prior.window)))
          ? 'duplicate-baseline-window' : null;
  const baseline = reason ? { status: 'incomplete', reason, median: null, diagnostics: null }
    : { status: 'comparable', match: reference, windows: native.map(run => run.window),
      median: timingMedians(native), diagnostics: ledgerDiagnostics(native) };
  const subtraction = Object.fromEntries(VARIANTS.map(variant => {
    const reports = ablations.filter(report => report?.ablation?.variant === variant);
    const missing = reason => [variant, { status: 'missing', reason, intervalP50DeltaMs: null }];
    if (reports.length === 0) return missing('no-variant-report');
    if (reports.length !== 1) return missing('one-variant-report-required');
    const report = reports[0];
    const run = report.scope === 'flight-cadence-ablation' && report.flightCadencePlan?.baselineEligible === false
      && reportedAblation(report, variant) ? readNativeCapture(report) : null;
    if (!run) return missing('ineligible-variant');
    if (!baseline.median) return missing('matched-baseline-unavailable');
    if (!sameMatch(reference, run.match, variant) || native.some(prior => sameWindow(prior.window, run.window))) {
      return missing('unmatched-variant');
    }
    const intervalP50Ms = run.capture.intervalMs.p50;
    return [variant, { status: 'comparable', window: run.window, intervalP50Ms,
      intervalP50DeltaMs: intervalP50Ms - baseline.median.intervalMs.p50,
      ...(report.ablation.scope ? { scope: report.ablation.scope } : {}) }];
  }));
  return {
    schema: 'spaceface.frame-cost-ledger.v1',
    evidence: 'source accepted world submissions; display scanout unmeasured',
    baseline, ablations: subtraction,
  };
}

function readReport(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read report ${path}: ${error.message}`, { cause: error });
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  try {
    const { values } = parseArgs({
      options: {
        baseline: { type: 'string', multiple: true, default: [] },
        ablation: { type: 'string', multiple: true, default: [] },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
    if (values.help) {
      console.log('Usage: node scripts/lib/frameCostLedgerRollup.mjs --baseline <report.json> --baseline <report.json> --baseline <report.json> [--ablation <report.json>]... [--out <ledger.json>]');
    } else {
      const ledger = rollupFrameCostLedger({
        baselines: values.baseline.map(readReport),
        ablations: values.ablation.map(readReport),
      });
      const json = `${JSON.stringify(ledger, null, 2)}\n`;
      if (values.out !== undefined) {
        mkdirSync(dirname(values.out), { recursive: true });
        writeFileSync(values.out, json);
      } else {
        process.stdout.write(json);
      }
      if (ledger.baseline.status === 'incomplete') process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
