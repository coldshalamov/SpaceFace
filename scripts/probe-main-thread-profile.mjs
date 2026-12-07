#!/usr/bin/env node
// Whole-process main-thread profile for the live game.
//
// Why this exists, in one sentence: an in-engine hitch classifier can only attribute work that
// happens inside its own callbacks, so anything expensive living in a *different* rAF callback,
// timer, or observer is invisible to it and can only ever be reported as a gap. On 2026-09-10 that
// gap ("externalScheduling") was 75% of every frame, and it was a hidden ship-preview canvas
// resizing itself 1.25x per frame — 59% of the whole main thread. A plain V8 CPU profile named the
// owner on the first run. See design/perf/PERF_ROOT_CAUSE_2026-09-10.md.
//
// Use this when the runtime witness reports a large unattributed residual, or whenever a frame is
// slower than the sum of everything you can measure. It is a diagnosis instrument, not a gate.
//
//   node scripts/probe-main-thread-profile.mjs [--ms=20000]
//     A held-thrust window of steady flight.
//   node scripts/probe-main-thread-profile.mjs --from-launch [--flight-ms=10000]
//     From the New Game click through every loading stage and into the first seconds of flight: the
//     stage timeline, main-thread time per stage (busy JavaScript vs native vs idle), every long
//     task, and the bytes fetched before flight. This is the window a player calls "it takes
//     forever to load". A stage that is mostly idle is waiting on something off the main thread.
//   node scripts/probe-main-thread-profile.mjs --from-launch --warm-second-launch
//     Make one public Launch to flight, return through Pause → Main Menu, then profile a second
//     public Launch in the same live Electron session. This is a warm-route diagnostic, not a cold
//     baseline; it does not add a dwell between the two launches.
//   --label=NAME          write under .devshots/main-thread-profile/NAME/ instead of the root
//   --keep-profile=NAME   reuse one named evidence profile instead of a fresh temporary one. The
//                         first run is a cold start; a later run with the same NAME starts with the
//                         GPU program cache and HTTP cache a returning player has.
//   --launch-dwell-ms=N   with --from-launch, stay N ms on the New Game screen before clicking Launch,
//                         as a player picking a ship does. Without it Launch is clicked at once, while
//                         the stage hull may still be building its shaders. A diagnosis switch (it told
//                         the preview's own shader links apart from the loading cook), never the
//                         baseline for a before/after comparison.
//   --footage-source=default|presented|video|video-frame
//                         choose the real flight-footage capture source for a steady-flight diagnostic;
//                         both arms use the same five-second post-first-frame opening delay.
//   --domain-profile=station|commodity
//                         choose the diagnostic domain mirror shape before the worker initializes;
//                         the default empty profile remains unchanged.
//   --trace-stacks        with --trace, include style/layout invalidation records and source stacks.
//   --eval-fire           hold the real primary mouse button on the flight canvas during --eval-file.
//   --post-eval-file=PATH collect follow-up evidence in the same flight after cadence and profiling stop.
//   --swarm-round=20     start the real Swarm run at the requested round, seed 4242.
//   --experiments=hide-hud,no-post,render-scale=0.5,no-shadows,skip-render
//                         bracket each named arm with baselines in one flight. Use --ms=15000
//                         and --trace for an additional traced baseline, or --experiments=baseline
//                         for one baseline. Each individual arm also has a --<arm> flag.
//   --drop-profile=NAME   delete that kept profile and exit
//   --baseline-source=PATH serve the validated ignored source manifest for an immutable
//                         historical comparison; assets and unlisted files remain canonical.
//   --late-enable-nocturne-shadows, with --from-launch, use the public Pause → Settings → Video
//                         control to enable local shadows after the default-off opening, then wait
//                         for the guarded depth-stage queue and first-use drain before a look capture.
//
// Writes .devshots/main-thread-profile/[NAME/]{profile.cpuprofile,report.md,canvas-census.json}.
// The .cpuprofile opens directly in Chrome DevTools' Performance panel (Load profile...).
//
// Conventions: isolated evidence Electron (never the player profile), writes only under the ignored
// .devshots tree, and always closes the app. Temporary profiles are removed; kept profiles only on
// --drop-profile.

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { distribution, installGameCadenceProbe, summarizeGameCadence } from './lib/gameCadenceProbe.mjs';
import { captureHostPowerState } from './lib/performancePowerState.mjs';
import { digestSourcePaths, listSrcJsSourcePaths } from './lib/validationFingerprint.mjs';
import {
  armoryLaunchWord, bootToMenu, clickText, crucibleToArmory, installFirstLightPromptHandler,
  racingToFlight, readLaunchedRunSeed, waitForPreparationLaunch,
} from './player-truth/routes.mjs';
import { pressNewGame } from './lib/titleRoute.mjs';
import { startSimulationWorkerProfile } from './lib/workerCpuProfile.mjs';
import { decodeTraceEvents, renderTraceSummaryMarkdown, summarizeMainThread } from './lib/rendererTraceSummary.mjs';
import { frameGapStats, smoothnessMarkdown, summarizeLoadingSmoothness } from './lib/loadingSmoothness.mjs';
import { formatPresentedCanvasContentSummary, selectPresentedCanvasFrames, summarizePresentedCanvasContent } from './lib/presentedCanvasContent.mjs';
import {
  flightStartFailureError,
  installFlightStartFailureObserver,
  normalizeFlightStartFailure,
} from './lib/flightStartFailure.mjs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import launchProtocol from './lib/electronLaunchProtocol.cjs';
import { buildIsolatedElectronEnv, createIsolatedElectronLaunch } from './lib/electronTestIsolation.mjs';
import {
  createElectronProcessMonitor,
  forceCloseOwnedElectronTree,
  waitForElectronProcessClose,
} from './lib/alphaLiveBaselineElectronContracts.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';

const { electronEvidenceProfileRoot, inspectElectronEvidenceProfilePath } = launchProtocol;
const { loadSourceOverlayManifest } = createRequire(import.meta.url)('./lib/gameServer.cjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argValue = (name) => {
  const hit = process.argv.find((arg) => arg.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
};
const baselineSourceArg = argValue('--baseline-source');
const baselineSourceManifestPath = baselineSourceArg
  ? path.resolve(ROOT, baselineSourceArg)
  : null;
if (baselineSourceManifestPath) {
  const relative = path.relative(ROOT, baselineSourceManifestPath).replace(/\\/g, '/');
  if (!relative || relative.startsWith('../') || !relative.startsWith('.devshots/')) {
    throw new Error('--baseline-source must point to an ignored manifest under .devshots/');
  }
}
const baselineSourceOverlay = baselineSourceManifestPath
  ? loadSourceOverlayManifest(baselineSourceManifestPath)
  : null;
const profileSourcePaths = [
  'index.html',
  ...await listSrcJsSourcePaths(ROOT),
  'scripts/lib/simWorkerHost.mjs', 'scripts/lib/simReadModel.mjs',
];
async function digestServedSourcePaths() {
  if (!baselineSourceOverlay) {
    return digestSourcePaths(ROOT, profileSourcePaths.slice(1));
  }
  const sourceTexts = {};
  for (const relativePath of profileSourcePaths) {
    const entry = baselineSourceOverlay.entries.get(relativePath);
    sourceTexts[relativePath] = entry
      ? entry.body.toString('utf8')
      : fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
  }
  // The overlay's per-file hashes are validated by the shared server; this digest binds the
  // merged source graph (pinned owned bytes + canonical current bytes for everything else).
  const { computeSourceSetDigest } = await import('./lib/validationFingerprint.mjs');
  return computeSourceSetDigest(sourceTexts);
}
const sourceDigest = await digestServedSourcePaths();
const probeDigest = await digestSourcePaths(ROOT, [
  'scripts/probe-main-thread-profile.mjs', 'scripts/lib/gameCadenceProbe.mjs',
  'scripts/lib/workerCpuProfile.mjs',
  'scripts/lib/presentedCanvasContent.mjs',
]);
const repositoryCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
let servedSourceOverlayIdentity = null;

function sourceOverlayMetadata() {
  if (!baselineSourceOverlay) return null;
  return {
    manifest: path.relative(ROOT, baselineSourceManifestPath).replace(/\\/g, '/'),
    sourceCommit: baselineSourceOverlay.identity.sourceCommit,
    sourceOverlayDigest: baselineSourceOverlay.identity.sourceOverlayDigest,
    fileCount: baselineSourceOverlay.identity.fileCount,
    totalBytes: baselineSourceOverlay.identity.totalBytes,
    servedIdentity: servedSourceOverlayIdentity,
  };
}
const safeName = (value, max) => String(value || '')
  .toLowerCase()
  .replace(/[^a-z0-9_-]+/g, '-')
  .replace(/^[-_]+/, '')
  .slice(0, max);

const FROM_LAUNCH = process.argv.includes('--from-launch');
const BUFFER_RESIZE_DIAG = process.argv.includes('--buffer-resize-diag');
const LATE_ENABLE_NOCTURNE_SHADOWS = process.argv.includes('--late-enable-nocturne-shadows');
const WINDOW_MS = Number(argValue('--ms') || process.env.SPACEFACE_PROFILE_MS || 20_000);
const FLIGHT_TAIL_MS = Number(argValue('--flight-ms') || 10_000);
const LAUNCH_DWELL_MS = Math.max(0, Number(argValue('--launch-dwell-ms')) || 0);
// --menu-dwell-ms waits on the title menu before the profile starts, the way a person reads it first: the boot-time background
// residency work finishes there, so New Game is not measured while it is still paying for the boot.
const MENU_DWELL_MS = Math.max(0, Number(argValue('--menu-dwell-ms')) || 0);
const LABEL = safeName(argValue('--label'), 48);
const KEEP_PROFILE = safeName(argValue('--keep-profile'), 40);
const DROP_PROFILE = safeName(argValue('--drop-profile'), 40);
const OUT_DIR = path.join(ROOT, '.devshots', 'main-thread-profile', ...(LABEL ? [LABEL] : []));
// Analyze large timeline captures only after the owned native runtime has closed.
const deferredTraceAnalyses = [];
const FIXED_SEED = 47;
const requestedFootageSource = argValue('--footage-source') || 'default';
if (!['default', 'presented', 'video', 'video-frame'].includes(requestedFootageSource)) {
  throw new Error(`--footage-source must be default, presented, video or video-frame (received ${requestedFootageSource})`);
}
const requestedDomainProfile = argValue('--domain-profile');
if (requestedDomainProfile != null && !['station', 'commodity'].includes(requestedDomainProfile)) {
  throw new Error(`--domain-profile must be station or commodity (received ${requestedDomainProfile})`);
}
const FOOTAGE_OPENING_DELAY_MS = 5_000;
// --chromium-arg=--flag lets an A/B run change one browser behaviour (for example
// --chromium-arg=--force-prefers-reduced-motion to see what the loading backdrop costs).
const EXTRA_CHROMIUM_ARGS = process.argv
  .filter((arg) => arg.startsWith('--chromium-arg='))
  .map((arg) => arg.slice('--chromium-arg='.length))
  .filter(Boolean);
// --trace records a Chrome timeline alongside the CPU profile and writes trace-summary.md: the
// main-thread self time per event inside each loading stage, which names the non-JS "(program)" work.
const TRACE = process.argv.includes('--trace');
const TRACE_STACKS = TRACE && process.argv.includes('--trace-stacks');
// --crucible profiles the swarm mode (seed 4242, default kit, drafts auto-answered) instead of open flight;
// --settle-ms=N flies N ms of that flight before the profile window starts (0 profiles the opening).
const swarmRoundArg = argValue('--swarm-round');
const SWARM_ROUND = swarmRoundArg === null ? null : Number(swarmRoundArg);
if (SWARM_ROUND !== null && (!Number.isInteger(SWARM_ROUND) || SWARM_ROUND < 1 || SWARM_ROUND > 30)) {
  throw new Error('--swarm-round must be an integer from 1 through 30');
}
const CRUCIBLE = process.argv.includes('--crucible') || SWARM_ROUND !== null;
const WARM_SECOND_LAUNCH = process.argv.includes('--warm-second-launch');
const CADENCE_ONLY = process.argv.includes('--cadence-only');
if (WARM_SECOND_LAUNCH && !FROM_LAUNCH) {
  throw new Error('--warm-second-launch requires --from-launch');
}
if (WARM_SECOND_LAUNCH && CRUCIBLE) {
  throw new Error('--warm-second-launch supports the public Adventure Launch route, not Crucible');
}
if (WARM_SECOND_LAUNCH && process.argv.includes('--racing')) {
  throw new Error('--warm-second-launch supports the public Adventure Launch route, not Racing');
}
if (WARM_SECOND_LAUNCH && (MENU_DWELL_MS > 0 || LAUNCH_DWELL_MS > 0)) {
  throw new Error('--warm-second-launch does not accept menu or launch dwell options');
}
const GAUNTLET = process.argv.includes('--gauntlet');
const RACING = process.argv.includes('--racing');
const WORKER_PROFILE = process.argv.includes('--worker-profile');
const SETTLE_MS = Math.max(0, Number(argValue('--settle-ms')) || 0);
const TRAVEL_MS = Math.max(0, Number(argValue('--travel-ms')) || 0);
// --gpu-timers turns the capability-gated GPU timer queries on for the profile window and prints the per-pass report
// (drawPreparedFrame, bloom passes): which GPU pass the frame is waiting on, where the main thread cannot see it.
const GPU_TIMERS = process.argv.includes('--gpu-timers');
// --eval-file=PATH runs a script in the page once the flight has settled. Its resolved value is saved as
// eval-result.json. With explicit profiling flags, the script replaces the timed steady-flight workload.
// Eval scripts can await __sfProfileScreenshot(label) to save a compositor screenshot in the output directory.
const EVAL_FILE = argValue('--eval-file');
const POST_EVAL_FILE = argValue('--post-eval-file');
const EVAL_THRUST = process.argv.includes('--eval-thrust') && !process.argv.includes('--eval-brake');
const EVAL_FIRE = process.argv.includes('--eval-fire');
const WORKER_COST = process.argv.includes('--worker-cost');
const PROFILE_EVAL = EVAL_FILE && (TRACE || CADENCE_ONLY || WORKER_PROFILE || GPU_TIMERS
  || WORKER_COST || argValue('--sampling-us') !== null);
if (EVAL_FILE && FROM_LAUNCH) throw new Error('--eval-file requires steady flight');
if (EVAL_FIRE && !EVAL_FILE) throw new Error('--eval-fire requires --eval-file');
if (SWARM_ROUND !== null && (FROM_LAUNCH || GAUNTLET || RACING)) {
  throw new Error('--swarm-round requires steady Swarm flight');
}
const perfArmNames = ['hide-hud', 'no-post', 'no-shadows', 'skip-render'];
const perfSingleArms = perfArmNames.filter(name => process.argv.includes(`--${name}`));
const perfScaleArg = argValue('--render-scale');
if (perfScaleArg !== null) perfSingleArms.push(`render-scale=${perfScaleArg}`);
const perfExperimentArg = argValue('--experiments');
if (perfSingleArms.length > 1 || (perfExperimentArg !== null && perfSingleArms.length)) {
  throw new Error('Use one experimental flag, or list the arms in --experiments');
}
if (argValue('--ack-limit') !== null) {
  throw new Error('--ack-limit has no probe seam in the worker');
}
const requestedPerfArms = perfExperimentArg === null ? perfSingleArms
  : perfExperimentArg === 'baseline' ? ['baseline']
    : ['baseline', ...perfExperimentArg.split(',').flatMap(name => [name, 'baseline'])];
const PERF_ARMS = requestedPerfArms.map(name => {
  if (name === 'baseline' || perfArmNames.includes(name)) return { name };
  const factor = name.startsWith('render-scale=') ? Number(name.slice('render-scale='.length)) : NaN;
  if (!(factor >= 0.5 && factor < 1)) throw new Error(`Invalid experiment arm: ${name}`);
  return { name, factor };
});
if (PERF_ARMS.length && (FROM_LAUNCH || EVAL_FILE || CADENCE_ONLY || WORKER_PROFILE || GPU_TIMERS
  || !Number.isFinite(WINDOW_MS) || WINDOW_MS <= 0)) {
  throw new Error('Experiments require positive --ms and the steady CPU profile without an eval or additional profilers');
}
if (POST_EVAL_FILE !== null && (!POST_EVAL_FILE.trim() || FROM_LAUNCH || EVAL_FILE || PERF_ARMS.length)) {
  throw new Error('--post-eval-file requires a path and one steady flight profile without --eval-file or experiments');
}
if (PERF_ARMS.length > 1 && TRACE) PERF_ARMS.push({ name: 'baseline-trace' });
if (LATE_ENABLE_NOCTURNE_SHADOWS && (!FROM_LAUNCH || CRUCIBLE || GAUNTLET || RACING || WARM_SECOND_LAUNCH || EVAL_FILE)) {
  throw new Error('--late-enable-nocturne-shadows requires a single public Adventure --from-launch route without --eval-file');
}
// --heap-sampling starts the V8 sampling heap profiler before New Game and, at the end of the held-thrust tail, writes
// which allocation sites still hold live memory (heap-sampling.json / heap-sampling.md), with the JS heap at each milestone.
const HEAP_SAMPLING = process.argv.includes('--heap-sampling');
// --hold-still skips the thrust during the flight tail, so scene content does not change with distance flown: a time-based
// startup cost then shows up as a cadence trend over the tail, a position-based one does not.
const HOLD_STILL = process.argv.includes('--hold-still');
// --sampling-us=N sets the CPU profiler's sampling interval in microseconds (default 500 for a launch, 200 for steady flight).
// A coarse interval (4000) keeps the profiler's own cost out of a loading-smoothness read.
const SAMPLING_US = Math.max(100, Number(argValue('--sampling-us')) || 0);
const EFFECTIVE_SAMPLING_US = SAMPLING_US > 100 ? SAMPLING_US : FROM_LAUNCH ? 500 : 200;
const TRACE_CATEGORIES = [
  '-*', 'toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing', 'gpu',
  ...(TRACE_STACKS ? [
    'disabled-by-default-devtools.timeline.stack',
    'disabled-by-default-devtools.timeline.invalidationTracking',
  ] : []),
];
const TRACE_DIAGNOSTIC_CATEGORIES = ['v8', 'disabled-by-default-v8.gc', 'renderer.scheduler', 'sequence_manager'];

async function startTrace(cdp) {
  const { categories } = await cdp.send('Tracing.getCategories').catch(error => {
    log(`trace category discovery unavailable: ${error.message}`);
    return { categories: [] };
  });
  const includedCategories = [
    ...TRACE_CATEGORIES,
    ...TRACE_DIAGNOSTIC_CATEGORIES.filter(category => categories.includes(category)),
  ];
  await cdp.send('Tracing.start', {
    traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories },
    transferMode: 'ReturnAsStream',
    streamFormat: 'json',
    streamCompression: 'gzip',
  });
  return includedCategories;
}

async function stopTraceToFile(cdp, outDir, includedCategories) {
  const complete = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.end');
  const { stream, streamCompression, dataLossOccurred } = await complete;
  const file = path.join(outDir, streamCompression === 'gzip' ? 'trace.json.gz' : 'trace.json');
  fs.writeFileSync(path.join(outDir, 'trace-capture.json'), JSON.stringify({
    includedCategories, streamCompression: streamCompression ?? 'none',
    dataLossOccurred: dataLossOccurred ?? null,
  }, null, 2));
  if (dataLossOccurred) log('Chrome reports trace data loss; trace is incomplete');
  const fd = fs.openSync(file, 'w');
  try {
    for (;;) {
      const chunk = await cdp.send('IO.read', { handle: stream, size: 4 * 1024 * 1024 });
      fs.writeSync(fd, chunk.base64Encoded ? Buffer.from(chunk.data, 'base64') : chunk.data);
      if (chunk.eof) break;
    }
  } finally {
    fs.closeSync(fd);
    await cdp.send('IO.close', { handle: stream }).catch(() => {});
  }
  return file;
}

const log = (message) => console.log(`[main-thread-profile ${new Date().toISOString().slice(11, 19)}] ${message}`);

async function boundedProbeOperation(label, timeoutMs, operation) {
  let timer = null;
  const work = Promise.resolve().then(operation).then(
    (value) => ({ settled: true, value }),
    (error) => ({ settled: true, error: String(error?.message || error) }),
  );
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ settled: false, error: `${label} timed out after ${timeoutMs} ms` }), timeoutMs);
  });
  const result = await Promise.race([work, timeout]);
  if (timer) clearTimeout(timer);
  return result;
}

function keptProfileDir(name) {
  // The evidence-profile contract only accepts creator-issued names: probe-<task>-<6 chars>.
  return path.join(electronEvidenceProfileRoot(os.tmpdir()), `probe-keep-${name}-000000`);
}

if (DROP_PROFILE) {
  const dir = keptProfileDir(DROP_PROFILE);
  const inspected = inspectElectronEvidenceProfilePath(dir);
  if (inspected.pass) {
    fs.rmSync(dir, { recursive: true, force: true });
    log(`dropped kept profile ${dir}`);
  } else {
    log(`nothing to drop at ${dir}: ${inspected.failures.join('; ')}`);
  }
  process.exit(0);
}

function createKeptElectronLaunch(name, baseEnv) {
  const userDataDir = keptProfileDir(name);
  const existed = fs.existsSync(userDataDir);
  fs.mkdirSync(userDataDir, { recursive: true });
  return {
    options: { args: ['.'], cwd: ROOT, timeout: 180_000, env: buildIsolatedElectronEnv({ baseEnv, userDataDir }) },
    userDataDir,
    existed,
    cleanup: () => true, // kept on purpose; --drop-profile removes it
  };
}

/** Every canvas in the document, with the two facts that expose an orphaned render surface. */
function canvasCensusInPage() {
  return Array.from(document.querySelectorAll('canvas')).map((canvas) => ({
    id: canvas.id || null,
    className: String(canvas.className || '') || null,
    backingWidth: canvas.width,
    backingHeight: canvas.height,
    clientWidth: canvas.clientWidth,
    clientHeight: canvas.clientHeight,
    display: getComputedStyle(canvas).display,
    connected: canvas.isConnected,
  }));
}

/** Renderer resource counts plus whatever the opening is still waiting on. */
function readGpuAndOpeningInPage() {
  const info = window.SF?.registry?.get?.('render')?.renderer?.info;
  let authored = null;
  try { authored = window.SF?.authoredVisualReadiness?.() || null; } catch { /* optional surface */ }
  return {
    programs: Array.isArray(info?.programs) ? info.programs.length : null,
    geometries: info?.memory?.geometries ?? null,
    textures: info?.memory?.textures ?? null,
    heapMb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    disposeProbeRuns: window.SF?.registry?.get?.('render')?.renderer?.userData?.spacefaceDisposeProbeRuns ?? null,
    // Draws that waited on a driver link (src/render/shaderLinkReporter.js link-block ledger).
    linkBlocks: (() => {
      try {
        const ledger = window.SF?.registry?.get?.('render')?.renderer?.userData?.spacefaceLinkBlocks;
        if (!ledger) return null;
        const families = Object.entries(ledger.byName || {})
          .map(([name, row]) => ({ name, count: row.count, waits: row.waits, totalMs: Math.round(row.totalMs) }))
          .sort((a, b) => b.totalMs - a.totalMs).slice(0, 12);
        return {
          count: ledger.count, waits: ledger.waits, programs: ledger.programs,
          totalMs: Math.round(ledger.totalMs), maxMs: Math.round(ledger.maxMs),
          families,
          worst: (ledger.worst || []).slice(0, 8).map((row) => ({
            ms: Math.round(row.ms), name: row.name, programId: row.programId ?? null,
            cacheKey: typeof row.cacheKey === 'string' ? row.cacheKey.slice(0, 1536) : null,
            stack: row.stack ? String(row.stack).slice(0, 700) : null,
          })),
        };
      } catch { return null; }
    })(),
    openingPending: Array.isArray(authored?.openingPending)
      ? authored.openingPending.slice(0, 12).map((entry) => (
        [entry.id, entry.status, entry.type, entry.defId].filter((bit) => bit != null && bit !== '').join(':')
      ))
      : null,
    openingPendingCount: Array.isArray(authored?.openingPending) ? authored.openingPending.length : null,
    openingGatePending: Array.isArray(authored?.openingGatePending)
      ? authored.openingGatePending.slice(0, 12).map((entry) => ({
        id: entry.id ?? null,
        status: entry.status ?? null,
        type: entry.type ?? null,
        defId: entry.defId ?? null,
      }))
      : null,
    openingGatePendingCount: Array.isArray(authored?.openingGatePending) ? authored.openingGatePending.length : null,
    flightReadyBlockers: Array.isArray(authored?.flightReadyBlockers)
      ? authored.flightReadyBlockers.slice(0, 12).map((entry) => ({
        kind: entry.kind ?? null,
        role: entry.role ?? null,
        id: entry.id ?? null,
        layer: entry.layer ?? null,
        type: entry.metadata?.type ?? null,
        ownerRole: entry.metadata?.role ?? null,
      }))
      : null,
    flightReadyBlockerCount: Array.isArray(authored?.flightReadyBlockers) ? authored.flightReadyBlockers.length : null,
    // The loading-shell cook ledger (src/render/pipelineReadiness.js): one row per awaited step.
    openingCookLedger: (() => {
      try {
        const ledger = window.SF?.state?.render?.loadSession?.census?.cookLedger
          ?? window.SF?.registry?.get?.('render')?.state?.render?.loadSession?.census?.cookLedger;
        return Array.isArray(ledger) ? JSON.parse(JSON.stringify(ledger)) : null;
      } catch { return null; }
    })(),
  };
}

/** One-shot runtime identity for a launch capture; unavailable renderer facts stay null. */
function readLaunchRuntimeBindingInPage() {
  let laneDiagnostic = null;
  try { laneDiagnostic = window.SF?.simLaneDiag?.() || null; } catch { /* diagnostic is optional */ }
  let renderer = null;
  try {
    const gl = window.SF?.state?.render?.renderer?.getContext?.();
    if (gl) {
      let debugInfo = null;
      let parallelShaderCompile = null;
      try { debugInfo = gl.getExtension('WEBGL_debug_renderer_info'); } catch { /* optional */ }
      try { parallelShaderCompile = !!gl.getExtension('KHR_parallel_shader_compile'); } catch { /* optional */ }
      const readParameter = (key) => {
        try { return key != null ? gl.getParameter(key) : null; } catch { return null; }
      };
      renderer = {
        vendor: readParameter(debugInfo?.UNMASKED_VENDOR_WEBGL),
        adapter: readParameter(debugInfo?.UNMASKED_RENDERER_WEBGL),
        parallelShaderCompile,
      };
    }
  } catch { /* renderer may have been disposed during shutdown */ }
  const lane = typeof laneDiagnostic?.lane === 'string' && laneDiagnostic.lane
    ? laneDiagnostic.lane
    : 'unknown';
  return {
    lane,
    laneDiagnostic: laneDiagnostic ? {
      lane: laneDiagnostic.lane ?? null,
      clockOwner: laneDiagnostic.clockOwner ?? null,
      workerClockMode: laneDiagnostic.workerClockMode ?? null,
      laneReady: laneDiagnostic.laneReady ?? null,
      domainProfile: laneDiagnostic.domainProfile ?? null,
      closed: laneDiagnostic.closed ?? null,
      inFlight: laneDiagnostic.inFlight ?? null,
      pendingRpcs: Number.isFinite(laneDiagnostic.pendingRpcs) ? laneDiagnostic.pendingRpcs : null,
    } : null,
    renderer,
  };
}

function sampleHostResources() {
  const cpus = os.cpus();
  const totals = cpus.reduce((out, cpu) => {
    out.idle += cpu.times.idle;
    out.total += Object.values(cpu.times).reduce((sum, value) => sum + value, 0);
    return out;
  }, { idle: 0, total: 0 });
  return {
    sampledAt: new Date().toISOString(),
    platform: process.platform,
    cpuModel: cpus[0]?.model || null,
    logicalCpuCount: cpus.length || null,
    cpuTimes: totals,
    freeMemoryBytes: os.freemem(),
    totalMemoryBytes: os.totalmem(),
  };
}

function summarizeHostResources(start, end) {
  const totalDelta = end.cpuTimes.total - start.cpuTimes.total;
  const idleDelta = end.cpuTimes.idle - start.cpuTimes.idle;
  return {
    start: { sampledAt: start.sampledAt, cpuTimes: start.cpuTimes, freeMemoryBytes: start.freeMemoryBytes },
    end: { sampledAt: end.sampledAt, cpuTimes: end.cpuTimes, freeMemoryBytes: end.freeMemoryBytes },
    platform: start.platform,
    cpuModel: start.cpuModel,
    logicalCpuCount: start.logicalCpuCount,
    totalMemoryBytes: start.totalMemoryBytes,
    hostBusyPct: totalDelta > 0 ? 100 * (1 - idleDelta / totalDelta) : null,
  };
}

/** The cook ledger as a table: which awaited step owned the loading time and how each one ended. */
function cookLedgerLines(ledger, timeline) {
  if (!Array.isArray(ledger) || ledger.length < 2) return [];
  const head = ledger[0]?.step === 'begin' ? ledger[0] : null;
  const lines = ['## Opening cook ledger', ''];
  const afterLaunch = (wallMs) => ((wallMs - timeline.launchWallMs) / 1000).toFixed(1);
  if (head && Number.isFinite(head.wallMs)) {
    lines.push(`The ${head.kind} cook began ${afterLaunch(head.wallMs)} s after Launch; flight began at ${afterLaunch(timeline.flightWallMs)} s. \`t\` is ms from the cook's start to the end of the step.`, '');
  }
  lines.push('| step | ms | outcome | t ms | detail |', '|---|---:|---|---:|---|');
  for (const row of ledger) {
    if (row === head) continue;
    const { step, ms, outcome, t, ...detail } = row;
    const text = Object.entries(detail)
      .map(([key, value]) => `${key}=${value !== null && typeof value === 'object' ? JSON.stringify(value) : value}`)
      .join(' ')
      .replace(/\|/g, '/');
    lines.push(`| ${step} | ${ms} | ${outcome} | ${t} | ${text} |`);
  }
  lines.push('');
  return lines;
}

const NATIVE_BUCKETS = new Set(['(program)', '(idle)', '(garbage collector)', '(root)']);

function profileIndex(profile) {
  const nodesById = new Map(profile.nodes.map((node) => [node.id, node]));
  const parentOf = new Map();
  for (const node of profile.nodes) {
    for (const childId of node.children || []) parentOf.set(childId, node.id);
  }
  // Microseconds from the profile start at which each sample was taken.
  const offsets = new Float64Array(profile.samples.length);
  let elapsed = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    elapsed += Math.max(0, profile.timeDeltas?.[i] || 0);
    offsets[i] = elapsed;
  }
  return { nodesById, parentOf, offsets };
}

function nodeLabel(node) {
  const frame = node.callFrame;
  const url = String(frame.url || '')
    .replace(/^https?:\/\/[^/]+\//, '')
    .replace(/^file:\/\/.*?([^/\\]+)$/, '$1');
  return `${frame.functionName || '(anonymous)'} @ ${url || 'native'}:${frame.lineNumber + 1}`;
}

function nodeFile(node) {
  const frame = node.callFrame;
  const url = String(frame.url || '').replace(/^https?:\/\/[^/]+\//, '').replace(/[?#].*$/, '');
  if (url) return url;
  return NATIVE_BUCKETS.has(frame.functionName) ? frame.functionName : '(native)';
}

/**
 * Self time per call frame, inclusive time per top-level entry point, and self time per source
 * file, optionally restricted to the sampled intervals in [fromMicros, toMicros).
 * The entry table is the one that names an owner: a parasite shows up as a top-level entry that is
 * not the game's own presentation frame.
 */
function summarizeProfile(profile, index, fromMicros = 0, toMicros = Infinity) {
  const { nodesById, parentOf, offsets } = index;
  const selfMicros = new Map();
  let totalMicros = 0;
  // V8 deltas lead into each sample. Attribute the interval after a sample to
  // that frame, leaving the unsampled startup and shutdown intervals out.
  for (let i = 0; i + 1 < profile.samples.length; i++) {
    if (offsets[i] >= toMicros) break;
    const delta = Math.min(offsets[i + 1], toMicros) - Math.max(offsets[i], fromMicros);
    if (delta <= 0) continue;
    totalMicros += delta;
    const id = profile.samples[i];
    selfMicros.set(id, (selfMicros.get(id) || 0) + delta);
  }

  const self = [...selfMicros.entries()]
    .map(([id, micros]) => ({ micros, node: nodesById.get(id) }))
    .filter((row) => row.node)
    .sort((a, b) => b.micros - a.micros);

  const entryMicros = new Map();
  const fileMicros = new Map();
  const buckets = { program: 0, idle: 0, gc: 0 };
  for (const [id, micros] of selfMicros) {
    const node = nodesById.get(id);
    const name = node?.callFrame?.functionName;
    if (name === '(program)') buckets.program += micros;
    else if (name === '(idle)') buckets.idle += micros;
    else if (name === '(garbage collector)') buckets.gc += micros;
    if (node) {
      const file = nodeFile(node);
      fileMicros.set(file, (fileMicros.get(file) || 0) + micros);
    }
    const chain = [];
    for (let cursor = id; cursor != null; cursor = parentOf.get(cursor)) chain.push(cursor);
    const entryId = chain.length >= 2 ? chain[chain.length - 2] : chain[chain.length - 1];
    const entryNode = nodesById.get(entryId);
    const key = entryNode ? nodeLabel(entryNode) : '(root)';
    entryMicros.set(key, (entryMicros.get(key) || 0) + micros);
  }

  return {
    totalMicros,
    self,
    buckets,
    entries: [...entryMicros.entries()].sort((a, b) => b[1] - a[1]),
    files: [...fileMicros.entries()].sort((a, b) => b[1] - a[1]),
  };
}

const pct = (micros, total) => `${((100 * micros) / (total || 1)).toFixed(1)}%`;
const msOf = (micros) => (micros / 1000).toFixed(1);
const sOf = (micros) => (micros / 1e6).toFixed(2);

function entryTable(summary, limit) {
  return [
    '## Top-level entry points (inclusive)',
    '',
    'The owner of the frame. Anything here that is not the game\'s own presentation frame is work',
    'the in-engine hitch classifier cannot see.',
    '',
    '| ms | share | entry |',
    '|---:|---:|---|',
    ...summary.entries.slice(0, limit)
      .map(([key, micros]) => `| ${msOf(micros)} | ${pct(micros, summary.totalMicros)} | \`${key}\` |`),
    '',
  ];
}

function selfTable(summary, rows, limit, heading) {
  return [
    heading,
    '',
    '| ms | share | function |',
    '|---:|---:|---|',
    ...rows.slice(0, limit)
      .map((row) => `| ${msOf(row.micros)} | ${pct(row.micros, summary.totalMicros)} | \`${nodeLabel(row.node)}\` |`),
    '',
  ];
}

function fileTable(summary, limit, heading) {
  return [
    heading,
    '',
    '| ms | share | source |',
    '|---:|---:|---|',
    ...summary.files.slice(0, limit)
      .map(([file, micros]) => `| ${msOf(micros)} | ${pct(micros, summary.totalMicros)} | \`${file}\` |`),
    '',
  ];
}

function censusLines(census, heading) {
  return [
    heading,
    '',
    'A canvas that is still `connected` with a zero client size is not in layout and cannot be seen.',
    'If its backing store is large, or grows between runs, it is an orphaned render surface.',
    '',
    '| id / class | backing store | client | display | connected |',
    '|---|---|---|---|---|',
    ...census.map((row) => `| ${row.id || row.className || '(none)'} | ${row.backingWidth}x${row.backingHeight} `
      + `| ${row.clientWidth}x${row.clientHeight} | ${row.display} | ${row.connected} |`),
    '',
  ];
}

function writeSteadyReport(profile, census, longTasks) {
  const summary = summarizeProfile(profile, profileIndex(profile));
  const lines = [
    '# Main-thread profile',
    '',
    `Window: ${msOf(summary.totalMicros)} ms of flight. Long tasks recorded in the window: **${longTasks.length}**.`,
    '',
    ...entryTable(summary, 15),
    ...selfTable(summary, summary.self, 25, '## Top self time'),
    ...fileTable(summary, 15, '## Self time by source'),
    ...censusLines(census, '## Canvas census during flight'),
  ];
  if (longTasks.length) {
    lines.push('## Long tasks in the window', '', '| start ms | duration ms |', '|---:|---:|');
    for (const task of longTasks.slice(0, 20)) {
      lines.push(`| ${Math.round(task.startTime)} | ${Math.round(task.duration)} |`);
    }
    lines.push('');
  }
  fs.writeFileSync(path.join(OUT_DIR, 'report.md'), lines.join('\n'), 'utf8');
  return summary;
}

/** Launch -> each loading stage -> flight -> end, as contiguous wall-clock phases. */
function buildLaunchPhases(timeline, stages) {
  const phases = [{ name: 'New Game screen (to Launch click)', from: timeline.newGameWallMs, to: timeline.launchWallMs }];
  const loading = stages.filter((stage) => stage.wallMs >= timeline.launchWallMs && stage.wallMs < timeline.flightWallMs);
  if (loading.length && loading[0].wallMs - timeline.launchWallMs > 50) {
    phases.push({ name: 'Launch click to first loading stage', from: timeline.launchWallMs, to: loading[0].wallMs });
  }
  loading.forEach((stage, i) => {
    phases.push({
      name: `loading: ${stage.id || '(unnamed)'}`,
      from: stage.wallMs,
      to: i + 1 < loading.length ? loading[i + 1].wallMs : timeline.flightWallMs,
    });
  });
  if (!loading.length) phases.push({ name: 'loading (no stage events seen)', from: timeline.launchWallMs, to: timeline.flightWallMs });
  phases.push({ name: 'first seconds of flight', from: timeline.flightWallMs, to: timeline.endWallMs });
  return phases.filter((phase) => Number.isFinite(phase.from) && Number.isFinite(phase.to) && phase.to > phase.from);
}

function resourceLines(resources, from, to) {
  const inWindow = resources.filter((entry) => entry.wallMs >= from && entry.wallMs < to);
  const heading = '## Fetched between Launch and flight';
  if (!inWindow.length) return [heading, '', 'No resource entries were observed in the loading window.', ''];
  const mb = (bytes) => (bytes / 1048576).toFixed(2);
  const extOf = (name) => {
    const match = /\.([a-z0-9]+)$/i.exec(String(name).replace(/[?#].*$/, ''));
    return match ? match[1].toLowerCase() : '(none)';
  };
  const groups = new Map();
  const delivery = { cache: 0, revalidated: 0, network: 0 };
  for (const entry of inWindow) {
    const ext = extOf(entry.name);
    const group = groups.get(ext) || { count: 0, encoded: 0, transfer: 0 };
    group.count += 1;
    group.encoded += entry.encodedBodySize || 0;
    group.transfer += entry.transferSize || 0;
    groups.set(ext, group);
    const transfer = entry.transferSize || 0;
    const encoded = entry.encodedBodySize || 0;
    if (transfer === 0 && encoded > 0) delivery.cache += 1;
    else if (transfer > 0 && transfer < encoded) delivery.revalidated += 1;
    else delivery.network += 1;
  }
  const totalEncoded = inWindow.reduce((sum, entry) => sum + (entry.encodedBodySize || 0), 0);
  const totalTransfer = inWindow.reduce((sum, entry) => sum + (entry.transferSize || 0), 0);
  const lines = [
    heading,
    '',
    `${inWindow.length} requests; ${mb(totalEncoded)} MB of bodies; ${mb(totalTransfer)} MB actually transferred. `
      + `Delivery: ${delivery.network} over the network, ${delivery.revalidated} revalidated (304), ${delivery.cache} straight from cache.`,
    '',
    '| type | requests | body MB | transferred MB |',
    '|---|---:|---:|---:|',
    ...[...groups.entries()].sort((a, b) => b[1].encoded - a[1].encoded)
      .map(([ext, group]) => `| ${ext} | ${group.count} | ${mb(group.encoded)} | ${mb(group.transfer)} |`),
    '',
    '| largest bodies | MB | transferred MB | fetch ms |',
    '|---|---:|---:|---:|',
    ...[...inWindow].sort((a, b) => (b.encodedBodySize || 0) - (a.encodedBodySize || 0)).slice(0, 15)
      .map((entry) => `| \`${String(entry.name).replace(/^https?:\/\/[^/]+\//, '')}\` | ${mb(entry.encodedBodySize || 0)} `
        + `| ${mb(entry.transferSize || 0)} | ${Math.round(entry.duration || 0)} |`),
    '',
  ];
  return lines;
}

/** The link-block ledger: how long draws waited on a driver link, by shader family, with the worst stacks. */
function linkBlockLines(blocks) {
  if (!blocks) return ['Link-block ledger unavailable (renderer.userData.spacefaceLinkBlocks missing).', ''];
  const lines = ['## Draws that waited on a driver link', '',
    `${blocks.waits} waits of 1 ms or more across ${blocks.programs} programs (${blocks.count} draw-path calls), ${(blocks.totalMs / 1000).toFixed(1)} s on the main thread, longest ${blocks.maxMs} ms.`, '',
    '| shader family | waits (>= 1 ms) | total ms |', '|---|---:|---:|'];
  for (const row of blocks.families || []) lines.push(`| ${row.name} | ${row.waits} | ${row.totalMs} |`);
  lines.push('');
  for (const row of blocks.worst || []) {
    lines.push(`- ${row.ms} ms \`${row.name}\`${row.stack ? ` — ${row.stack}` : ''}`);
  }
  lines.push('');
  return lines;
}

function writeLaunchReport({ profile, trace, timeline, atFlight, atEnd, census, profileNote, captureMetadata }) {
  const index = profileIndex(profile);
  const toMicros = (wallMs) => Math.max(0, (wallMs - timeline.profileStartWallMs) * 1000);
  const phases = buildLaunchPhases(timeline, trace.stages);
  const secondsBetween = (a, b) => ((b - a) / 1000).toFixed(1);
  const lines = [
    '# Launch-to-flight main-thread profile',
    '',
    `Profile: ${profileNote}. New Game seed ${FIXED_SEED}.`,
    ...(captureMetadata?.launch ? [
      `Launch mode: ${captureMetadata.launch.mode}.`,
      ...(captureMetadata.launch.warmup ? [
        `Warm-up: first public Launch reached flight in ${captureMetadata.launch.warmup.launchToFlightMs} ms; `
        + `returned through Main Menu in the same Electron session.`,
        'Cook ledger: cumulative across the warm-up and measured Launch; individual entries are not segmented by launch.',
        `Warm-up context at flight: ${JSON.stringify(captureMetadata.launch.warmup.rendererAtFlight || null)}.`,
        `Warm context before measured Launch: ${JSON.stringify(captureMetadata.launch.contextBeforeMeasuredLaunch || null)}.`,
        `Link ledger: ${captureMetadata.launch.linkLedgerReset ? 'reset before measured Launch' : 'not reset'}.`,
      ] : []),
    ] : []),
    '',
    `**Launch click to flight: ${secondsBetween(timeline.launchWallMs, timeline.flightWallMs)} s.** `
      + `New Game click to flight: ${secondsBetween(timeline.newGameWallMs, timeline.flightWallMs)} s. `
      + `The profile continues ${secondsBetween(timeline.flightWallMs, timeline.endWallMs)} s into held-thrust flight.`,
    '',
    '## Runtime and host binding',
    '',
    `- Source commit: ${captureMetadata?.source?.sourceCommit || 'unknown'}; merged source digest: ${captureMetadata?.source?.mergedSourceDigest || 'unknown'}.`,
    `- Baseline: ${captureMetadata?.source?.baselineManifest || 'none'}; source commit ${captureMetadata?.source?.baselineSourceCommit || 'n/a'}; overlay digest ${captureMetadata?.source?.baselineOverlayDigest || 'n/a'}.`,
    `- Simulation lane: ${captureMetadata?.runtime?.lane || 'unknown'}; diagnostic ${JSON.stringify(captureMetadata?.runtime?.laneDiagnostic ?? null)}.`,
    `- WebGL: vendor ${captureMetadata?.runtime?.renderer?.vendor || 'unknown'}; adapter ${captureMetadata?.runtime?.renderer?.adapter || 'unknown'}; KHR_parallel_shader_compile ${captureMetadata?.runtime?.renderer?.parallelShaderCompile == null ? 'unknown' : captureMetadata.runtime.renderer.parallelShaderCompile ? 'available' : 'unavailable'}.`,
    `- Host: ${captureMetadata?.host?.cpuModel || 'unknown'} (${captureMetadata?.host?.logicalCpuCount ?? '?'} logical CPUs); busy ${captureMetadata?.host?.hostBusyPct == null ? 'unknown' : `${captureMetadata.host.hostBusyPct.toFixed(1)}%`}; free memory ${captureMetadata?.host?.start?.freeMemoryBytes ?? 'unknown'} → ${captureMetadata?.host?.end?.freeMemoryBytes ?? 'unknown'} bytes of ${captureMetadata?.host?.totalMemoryBytes ?? 'unknown'}.`,
    '',
    '## Where the time went, by phase',
    '',
    'Busy is sampled main-thread time that is not idle. `(program)` is native work outside JavaScript',
    '(Blink, GPU command submission, compositor hand-off). A phase that is mostly idle is waiting on',
    'something off the main thread: driver shader compiles, network, decoding workers, timers.',
    '',
    '| phase | wall s | busy s | JS s | (program) s | idle s | GC s | long tasks (n / ms) |',
    '|---|---:|---:|---:|---:|---:|---:|---|',
  ];
  for (const phase of phases) {
    const summary = summarizeProfile(profile, index, toMicros(phase.from), toMicros(phase.to));
    phase.summary = summary;
    const busy = summary.totalMicros - summary.buckets.idle;
    const js = busy - summary.buckets.program - summary.buckets.gc;
    const tasks = trace.longTasks.filter((task) => task.wallMs >= phase.from && task.wallMs < phase.to);
    const taskMs = tasks.reduce((sum, task) => sum + task.duration, 0);
    lines.push(`| ${phase.name} | ${((phase.to - phase.from) / 1000).toFixed(2)} | ${sOf(busy)} | ${sOf(js)} `
      + `| ${sOf(summary.buckets.program)} | ${sOf(summary.buckets.idle)} | ${sOf(summary.buckets.gc)} `
      + `| ${tasks.length} / ${Math.round(taskMs)} |`);
  }
  lines.push('');

  for (const phase of phases) {
    if (phase.to - phase.from < 400) continue;
    const summary = phase.summary;
    const busyRows = summary.self.filter((row) => row.node.callFrame.functionName !== '(idle)');
    lines.push(`## ${phase.name} — ${((phase.to - phase.from) / 1000).toFixed(2)} s`, '');
    lines.push(...selfTable(summary, busyRows, 14, '### Top self time (idle excluded)'));
    lines.push(...fileTable(summary, 10, '### Self time by source'));
  }

  const phaseOf = (wallMs) => phases.find((phase) => wallMs >= phase.from && wallMs < phase.to)?.name || 'outside the profile';
  const tasks = [...trace.longTasks].sort((a, b) => a.wallMs - b.wallMs);
  lines.push('## Long tasks from New Game to the end of the profile', '');
  if (tasks.length) {
    lines.push('| at s (after Launch) | duration ms | during |', '|---:|---:|---|');
    for (const task of tasks.filter((entry) => entry.wallMs >= timeline.newGameWallMs).slice(0, 60)) {
      lines.push(`| ${secondsBetween(timeline.launchWallMs, task.wallMs)} | ${Math.round(task.duration)} | ${phaseOf(task.wallMs)} |`);
    }
  } else {
    lines.push('None observed.');
  }
  lines.push('');

  if (trace.rafStamps?.length) {
    const toPerf = (wallMs) => wallMs - trace.timeOrigin;
    const windows = phases.map((phase) => ({ id: phase.name, fromMs: toPerf(phase.from), toMs: toPerf(phase.to) }));
    lines.push(...smoothnessMarkdown(summarizeLoadingSmoothness({
      rafStamps: trace.rafStamps, loaf: trace.loaf, video: trace.video, windows,
    })));
  }

  if (trace.rafStamps?.length && timeline.endWallMs > timeline.flightWallMs) {
    lines.push('## Flight cadence by two-second bucket', '', '| seconds into flight | fps | p95 ms | worst ms | frames > 50 ms |', '|---|---:|---:|---:|---:|');
    for (let at = 0; timeline.flightWallMs + at * 1000 < timeline.endWallMs; at += 2) {
      const from = timeline.flightWallMs + at * 1000 - trace.timeOrigin;
      const to = Math.min(timeline.endWallMs, timeline.flightWallMs + (at + 2) * 1000) - trace.timeOrigin;
      const g = frameGapStats(trace.rafStamps, from, to);
      lines.push(`| ${at}-${at + 2} | ${g.fps.toFixed(1)} | ${g.p95.toFixed(1)} | ${g.worst.toFixed(0)} | ${g.over50} |`);
    }
    lines.push('');
  }

  lines.push(...resourceLines(trace.resources, timeline.launchWallMs, timeline.flightWallMs));

  lines.push('## Renderer resources', '', '| moment | programs | geometries | textures | JS heap MB |', '|---|---:|---:|---:|---:|');
  for (const [moment, snapshot] of [['entering flight', atFlight], ['end of profile', atEnd]]) {
    lines.push(`| ${moment} | ${snapshot?.programs ?? '?'} | ${snapshot?.geometries ?? '?'} | ${snapshot?.textures ?? '?'} | ${snapshot?.heapMb ?? '?'} |`);
  }
  lines.push('');
  lines.push(`Dispose-registration probe renders: ${atFlight?.disposeProbeRuns ?? '?'} at flight, ${atEnd?.disposeProbeRuns ?? '?'} at end of profile (once per context generation is right).`, '');
  lines.push(...linkBlockLines(atEnd?.linkBlocks || atFlight?.linkBlocks));
  if (atFlight?.openingPending?.length) {
    lines.push(`Current opening-composition candidates sampled after the flight witness changed mode (diagnostic only, not the readiness blocker set): ${atFlight.openingPending.map((id) => `\`${id}\``).join(', ')}.`, '');
  }
  if (Array.isArray(atFlight?.flightReadyBlockers)) {
    const blockers = atFlight.flightReadyBlockers.map((entry) => {
      const details = [entry.kind, entry.role, entry.id, entry.layer, entry.type, entry.ownerRole]
        .filter((value) => value != null && value !== '');
      return details.join(':') || 'unknown';
    });
    lines.push(`Explicit FlightReadySet blockers in that post-flight sample: ${blockers.length ? blockers.map((id) => `\`${id}\``).join(', ') : 'none'}.`, '');
  }
  try {
    lines.push(...cookLedgerLines(atEnd?.openingCookLedger || atFlight?.openingCookLedger, timeline));
  } catch (error) {
    lines.push(`Opening cook ledger could not be formatted: ${error?.message}`, '');
  }

  lines.push(...entryTable(summarizeProfile(profile, index), 12));
  lines.push(...censusLines(census, '## Canvas census at the end of the profile'));
  fs.writeFileSync(path.join(OUT_DIR, 'report.md'), lines.join('\n'), 'utf8');
}

async function installLaunchObservers(page) {
  await page.evaluate(() => {
    const trace = { stages: [], longTasks: [], resources: [], observers: [], unsubscribe: null };
    try {
      const longTaskObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          trace.longTasks.push({ startTime: entry.startTime, duration: entry.duration, wallMs: performance.timeOrigin + entry.startTime });
        }
      });
      longTaskObserver.observe({ type: 'longtask', buffered: true });
      trace.observers.push(longTaskObserver);
    } catch { /* long-task observation is best-effort */ }
    try {
      // An observer, not getEntriesByType: the resource timing buffer holds only 250 entries.
      const resourceObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          trace.resources.push({
            name: entry.name,
            initiatorType: entry.initiatorType,
            transferSize: entry.transferSize,
            encodedBodySize: entry.encodedBodySize,
            duration: entry.duration,
            wallMs: performance.timeOrigin + entry.startTime,
          });
        }
      });
      resourceObserver.observe({ type: 'resource' });
      trace.observers.push(resourceObserver);
    } catch { /* resource observation is best-effort */ }
    // What the player sees: the page's own frame cadence, long animation frames (with the scripts that held
    // them) and the backdrop video's dropped frames. Read by scripts/lib/loadingSmoothness.mjs.
    trace.rafStamps = [];
    trace.loaf = [];
    trace.video = [];
    trace.timeOrigin = performance.timeOrigin;
    let rafActive = true;
    const rafTick = (now) => {
      if (!rafActive) return;
      if (trace.rafStamps.length < 60000) trace.rafStamps.push(now);
      requestAnimationFrame(rafTick);
    };
    requestAnimationFrame(rafTick);
    trace.observers.push({ disconnect() { rafActive = false; } });
    try {
      const loafObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (trace.loaf.length >= 800) break;
          trace.loaf.push({
            startTime: entry.startTime,
            duration: entry.duration,
            blockingDuration: entry.blockingDuration,
            scripts: (entry.scripts || []).slice(0, 8).map((script) => ({
              sourceURL: script.sourceURL,
              sourceFunctionName: script.sourceFunctionName,
              invoker: script.invoker,
              duration: script.duration,
              forcedStyleAndLayoutDuration: script.forcedStyleAndLayoutDuration,
            })),
          });
        }
      });
      loafObserver.observe({ type: 'long-animation-frame', buffered: true });
      trace.observers.push(loafObserver);
    } catch { /* long-animation-frame needs Chrome 123+; absent means no attribution rows */ }
    const videoTimer = setInterval(() => {
      const video = document.querySelector('video');
      const quality = video && typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null;
      if (quality) trace.video.push({ t: performance.now(), total: quality.totalVideoFrames, dropped: quality.droppedVideoFrames });
    }, 250);
    trace.observers.push({ disconnect() { clearInterval(videoTimer); } });
    const bus = window.SF?.bus;
    if (bus && typeof bus.on === 'function') {
      trace.unsubscribe = bus.on('game:loadingProgress', (payload = {}) => {
        const id = String(payload.id || '');
        const last = trace.stages[trace.stages.length - 1];
        if (!last || last.id !== id) trace.stages.push({ id, wallMs: Date.now() });
      });
    }
    window.__SF_PROFILE_LAUNCH__ = trace;
  });
}

// The public launch boundary reports a structured game:startFailed event before the state returns
// to the menu. Keep this observer separate from the loading-stage recorder so each launch attempt
// can be armed before its public control is clicked and disposed when the route reaches flight.
// Passing the self-contained installer directly avoids adding a diagnostic module request to the
// measured page, including when a historical source overlay predates this helper.
async function installFlightFailureObserver(page, { timeoutMs = 60_000 } = {}) {
  await page.waitForFunction(() => typeof window.SF?.bus?.on === 'function', null, { timeout: timeoutMs });
  const result = await page.evaluate(installFlightStartFailureObserver).catch(() => ({ installed: false }));
  if (!result.installed) throw new Error('game:startFailed observer could not arm after window.SF.bus became available');
  return result;
}

async function disposeFlightFailureObserver(page) {
  await page.evaluate(() => {
    try { globalThis.__SF_PROFILE_FLIGHT_FAILURE_WATCH__?.dispose?.(); } catch { /* route teardown */ }
  }).catch(() => {});
}

function flightWaitAbortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('flight wait cancelled after the launch route settled');
  error.name = 'AbortError';
  return error;
}

async function waitForFlightPoll(page, pollMs, signal) {
  if (!signal) return page.waitForTimeout(pollMs);
  if (signal.aborted) throw flightWaitAbortError(signal);
  await new Promise((resolve, reject) => {
    let timer = setTimeout(() => {
      timer = null;
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, pollMs);
    function onAbort() {
      if (timer == null) return;
      clearTimeout(timer);
      timer = null;
      signal.removeEventListener('abort', onAbort);
      reject(flightWaitAbortError(signal));
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function collectLaunchObservers(page) {
  return page.evaluate(() => {
    const trace = window.__SF_PROFILE_LAUNCH__;
    if (!trace) return { stages: [], longTasks: [], resources: [], rafStamps: [], loaf: [], video: [], timeOrigin: 0 };
    for (const observer of trace.observers) {
      try { observer.disconnect(); } catch { /* already gone */ }
    }
    try { trace.unsubscribe?.(); } catch { /* bus already torn down */ }
    delete window.__SF_PROFILE_LAUNCH__;
    return {
      stages: trace.stages,
      longTasks: trace.longTasks,
      resources: trace.resources,
      rafStamps: trace.rafStamps || [],
      loaf: trace.loaf || [],
      video: trace.video || [],
      timeOrigin: trace.timeOrigin || 0,
    };
  }).catch(() => ({ stages: [], longTasks: [], resources: [] }));
}

/**
 * A visible button by its text, found with a plain DOM query. Playwright's role locators build an ARIA tree of the page
 * inside the page's main thread (isElementHiddenForAria, getAriaRole, queryRole) and run actionability polls: that showed
 * up as 50-100 ms long tasks on the New Game screen and at the Launch click, in the very windows being measured.
 */
async function findButtonCenter(page, pattern) {
  return page.evaluate(([source, flags]) => {
    const re = new RegExp(source, flags);
    for (const button of document.querySelectorAll('button')) {
      if (!re.test((button.textContent || '').trim())) continue;
      const rect = button.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }
    return null;
  }, [pattern.source, pattern.flags]);
}

async function waitForButton(page, pattern, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const center = await findButtonCenter(page, pattern).catch(() => null);
    if (center) return center;
    if (Date.now() > deadline) return null;
    await page.waitForTimeout(150);
  }
}

async function waitForPublicNewGame(page) {
  return page.locator('[data-screen="mainMenu"] [data-action="newGame"]').first()
    .waitFor({ state: 'visible', timeout: 120_000 }).then(() => true, () => false);
}

async function clickButton(page, pattern, timeoutMs = 60_000) {
  const center = await waitForButton(page, pattern, timeoutMs);
  if (!center) throw new Error(`button ${pattern} never appeared`);
  await page.mouse.click(center.x, center.y);
}

async function armPublicLaunchClickTimestamp(page) {
  const armed = await page.evaluate(() => {
    const stampKey = '__SF_PROFILE_PUBLIC_LAUNCH_CLICK__';
    const cleanupKey = '__SF_PROFILE_PUBLIC_LAUNCH_CLICK_CLEANUP__';
    try { globalThis[cleanupKey]?.(); } catch { /* clear an earlier attempt */ }
    delete globalThis[stampKey];
    const listener = (event) => {
      if (!event.isTrusted) return;
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      if (!button || !/^Launch$/i.test((button.textContent || '').trim())) return;
      globalThis[stampKey] = {
        wallMs: Date.now(),
        eventTimeStamp: event.timeStamp,
      };
      globalThis[cleanupKey]?.();
    };
    const cleanup = () => {
      document.removeEventListener('click', listener, true);
      if (globalThis[cleanupKey] === cleanup) delete globalThis[cleanupKey];
    };
    globalThis[cleanupKey] = cleanup;
    document.addEventListener('click', listener, true);
    return true;
  });
  if (!armed) throw new Error('could not arm the public Launch click timestamp');
}

async function takePublicLaunchClickTimestamp(page) {
  return page.evaluate(() => {
    const stampKey = '__SF_PROFILE_PUBLIC_LAUNCH_CLICK__';
    const cleanupKey = '__SF_PROFILE_PUBLIC_LAUNCH_CLICK_CLEANUP__';
    try { globalThis[cleanupKey]?.(); } catch { /* page may be navigating */ }
    const stamp = globalThis[stampKey] || null;
    delete globalThis[stampKey];
    delete globalThis[cleanupKey];
    return stamp;
  }).catch(() => null);
}

async function clickPublicLaunchButton(page, timeoutMs = 60_000) {
  const center = await waitForButton(page, /^Launch$/i, timeoutMs);
  if (!center) return null;
  await armPublicLaunchClickTimestamp(page);
  let clickError = null;
  try {
    await page.mouse.click(center.x, center.y);
  } catch (error) {
    clickError = error;
  }
  const stamp = await takePublicLaunchClickTimestamp(page);
  if (clickError) throw clickError;
  if (!stamp || !Number.isFinite(stamp.wallMs)) {
    throw new Error('trusted public Launch click timestamp was not captured');
  }
  return stamp;
}

async function rememberWarmRendererContext(page) {
  return page.evaluate(() => {
    const renderer = window.SF?.registry?.get?.('render')?.renderer || null;
    const context = renderer?.getContext?.() || null;
    if (!renderer || !context || typeof WeakRef !== 'function') {
      return { available: false, reason: !renderer || !context ? 'renderer/context unavailable' : 'WeakRef unavailable' };
    }
    // Keep only weak references across the public menu return; the profiler must not keep the
    // previous render owner alive or distort its teardown/lifetime.
    window.__SF_PROFILE_WARM_RENDER_CONTEXT__ = {
      available: true,
      renderer: new WeakRef(renderer),
      canvas: new WeakRef(renderer.domElement),
      context: new WeakRef(context),
      contextLostAtFlight: typeof context.isContextLost === 'function' ? context.isContextLost() : null,
    };
    return {
      available: true,
      contextLostAtFlight: window.__SF_PROFILE_WARM_RENDER_CONTEXT__.contextLostAtFlight,
      programCountAtFlight: Array.isArray(renderer.info?.programs) ? renderer.info.programs.length : null,
    };
  });
}

async function compareWarmRendererContext(page) {
  return page.evaluate(() => {
    const prior = window.__SF_PROFILE_WARM_RENDER_CONTEXT__ || null;
    const renderer = window.SF?.registry?.get?.('render')?.renderer || null;
    const context = renderer?.getContext?.() || null;
    delete window.__SF_PROFILE_WARM_RENDER_CONTEXT__;
    if (!prior || !prior.available || !renderer || !context) {
      return { available: false, reason: !prior?.available ? prior?.reason || 'warm reference unavailable' : 'second renderer/context unavailable' };
    }
    const priorRenderer = prior.renderer?.deref?.() || null;
    const priorCanvas = prior.canvas?.deref?.() || null;
    const priorContext = prior.context?.deref?.() || null;
    return {
      available: true,
      rendererRetained: !!priorRenderer,
      canvasRetained: !!priorCanvas,
      contextRetained: !!priorContext,
      sameRenderer: priorRenderer ? priorRenderer === renderer : null,
      sameCanvas: priorCanvas ? priorCanvas === renderer.domElement : null,
      sameWebglContext: priorContext ? priorContext === context : null,
      contextLostAtFlight: prior.contextLostAtFlight,
      contextLostBeforeMeasuredLaunch: typeof context.isContextLost === 'function' ? context.isContextLost() : null,
      programCountBeforeMeasuredLaunch: Array.isArray(renderer.info?.programs) ? renderer.info.programs.length : null,
    };
  });
}

async function returnToTitleThroughPublicControls(page) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () => window.SF?.ctx?.screenManager?.top?.() === 'pause', null, { timeout: 30_000 },
  );
  await page.getByRole('button', { name: 'Main Menu', exact: true }).click({ timeout: 30_000 });
  const confirmation = page.locator('#sf-confirm-root.sf-confirm--in [role="dialog"]');
  await confirmation.waitFor({ state: 'visible', timeout: 30_000 });
  await confirmation.locator('.sf-confirm__ok').click();
  if (!(await waitForPublicNewGame(page))) {
    throw new Error('public Main Menu confirmation did not return to the title New Game control');
  }
}

async function warmPublicLaunchAndReturnToTitle(page) {
  if (!(await waitForPublicNewGame(page))) {
    throw new Error('the title menu never showed New Game for the warm-up launch');
  }
  await installFlightFailureObserver(page, { timeoutMs: 60_000 });
  let launchWallMs;
  let flightWallMs;
  let contextAtFlight;
  try {
    await openNewGameWithSeed(page);
    const launchClick = await clickPublicLaunchButton(page);
    if (!launchClick) throw new Error('Launch control was not present for the warm-up run');
    launchWallMs = launchClick.wallMs;
    flightWallMs = await waitForFlight(page, 240_000, 250);
    contextAtFlight = await rememberWarmRendererContext(page);
    log(`warm-up public Adventure reached flight in ${flightWallMs - launchWallMs} ms`);
  } finally {
    await disposeFlightFailureObserver(page);
  }
  await returnToTitleThroughPublicControls(page);
  return { launchToFlightMs: flightWallMs - launchWallMs, contextAtFlight };
}

async function resetLinkBlockLedgerForMeasuredLaunch(page) {
  const reset = await page.evaluate(() => {
    const ledger = window.SF?.registry?.get?.('render')?.renderer?.userData?.spacefaceLinkBlocks;
    if (!ledger || typeof ledger.reset !== 'function') return false;
    ledger.reset();
    return true;
  });
  if (!reset) throw new Error('warm Launch could not reset the existing shader-link ledger before measurement');
  return true;
}

async function clickNewGameAndLaunch(page) {
  await openNewGameWithSeed(page);
  try {
    await clickButton(page, /^Launch$/i);
  } catch {
    log('no Launch button on this route; continuing');
  }
}

async function openNewGameWithSeed(page) {
  const step = (name, ok, detail) => { if (ok) log(`${name}: ${detail}`); };
  await installFirstLightPromptHandler(page, step);
  try {
    // Locator actions let the existing public First Light handler answer its one known prompt;
    // after the menu action, wait for ScreenManager's canonical top-screen transition before
    // addressing New Game controls.
    await pressNewGame(page);
    await page.waitForFunction(
      () => window.SF?.ctx?.screenManager?.top?.() === 'newGame',
      null,
      { timeout: 60_000 },
    );
    await page.locator('#sf-ng-seed').fill(String(FIXED_SEED));
    log(`New Game seed ${FIXED_SEED}`);
  } catch (error) {
    await writeNewGameSetupFailure(page, error);
    throw error;
  }
}

async function writeNewGameSetupFailure(page, error) {
  const ui = await page.evaluate(() => {
    const visible = (node) => {
      if (!node) return false;
      const style = getComputedStyle(node), rect = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity || 1) > 0.01 && rect.width > 0 && rect.height > 0;
    };
    const prompt = document.querySelector('#sf-confirm-root.sf-confirm--in [role="dialog"]');
    return {
      topScreen: window.SF?.ctx?.screenManager?.top?.() || null,
      visiblePrompt: visible(prompt) ? String(prompt.innerText || '').slice(0, 1200) : null,
      newGameVisible: visible(document.querySelector('[data-screen="newGame"]')),
      seedVisible: visible(document.querySelector('#sf-ng-seed')),
    };
  }).catch(snapshotError => ({ snapshotError: String(snapshotError?.message || snapshotError) }));
  try {
    await page.screenshot({ path: path.join(OUT_DIR, 'new-game-setup-failure.png'), timeout: 5_000 });
  } catch { /* the page may already be closing */ }
  fs.writeFileSync(path.join(OUT_DIR, 'new-game-setup-failure.json'), JSON.stringify({
    error: String(error?.stack || error),
    ui,
  }, null, 2), 'utf8');
}

async function waitForFlight(page, timeoutMs, pollMs, { signal = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let mode = null;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw flightWaitAbortError(signal);
    const snapshot = await page
      .evaluate(() => {
        let mode = null;
        let failure = null;
        try { mode = window.__SF_WITNESS__?.verdict?.()?.facts?.mode ?? null; } catch { /* witness is best-effort */ }
        try { failure = window.__SF_PROFILE_FLIGHT_FAILURE_WATCH__?.read?.() || null; } catch { /* route teardown */ }
        return { mode, failure };
      })
      .catch(() => ({ mode: null, failure: null }));
    mode = snapshot.mode;
    if (snapshot.failure) throw flightStartFailureError(snapshot.failure, mode);
    if (mode === 'flight') return Date.now();
    await waitForFlightPoll(page, pollMs, signal);
  }
  throw new Error(`never entered flight (mode=${mode})`);
}

function readNocturneShadowRouteStateInPage() {
  const state = window.SF?.state;
  const owner = window.SF?.registry?.get?.('render');
  const renderer = owner?.renderer;
  const pending = owner?._pendingDepthStageRoots;
  const ledger = renderer?.userData?.spacefaceLinkBlocks;
  return {
    mode: state?.mode ?? null,
    tick: Number(state?.tick) || 0,
    nocturne: state?.settings?.video?.nocturne ?? null,
    nocturneShadows: state?.settings?.video?.nocturneShadows ?? null,
    solarShadows: state?.settings?.video?.shadows ?? null,
    shadowConfigured: owner?._nocturne?.shadowConfigured === true,
    shadowsEnabled: owner?._nocturne?.shadowsEnabled === true,
    unusedTracker: !!renderer?.userData?.spacefaceUnusedPrograms,
    scheduled: owner?._depthStageScheduled === true,
    pendingRoots: Number(pending?.size) || 0,
    programs: Array.isArray(renderer?.info?.programs) ? renderer.info.programs.length : null,
    unusedPrograms: Number(renderer?.userData?.spacefaceUnusedPrograms?.size) || 0,
    linkBlocks: Number(ledger?.count) || 0,
    linkWaits: Number(ledger?.waits) || 0,
    linkWaitMs: Number(ledger?.totalMs) || 0,
    contextStateIsPublishedState: window.SF?.ctx?.state === state,
    contextNocturneShadows: window.SF?.ctx?.state?.settings?.video?.nocturneShadows ?? null,
  };
}

async function enableNocturneShadowsThroughPublicSettings(page) {
  await page.waitForFunction(() => window.SF?.state?.mode === 'flight'
    && Number(window.SF?.state?.tick) > 0
    && Number.isFinite(window.SF?.state?.render?.loadSession?.paint?.firstPlayableFrameAt),
  null, { timeout: 180_000, polling: 100 });
  const before = await page.evaluate(readNocturneShadowRouteStateInPage);
  if (before.mode !== 'flight' || before.nocturne !== true || before.nocturneShadows !== false
      || before.solarShadows !== false || !before.shadowConfigured || before.shadowsEnabled) {
    throw new Error(`late shadow route requires default-off local shadows in ordinary flight: ${JSON.stringify(before)}`);
  }

  log('opening public Pause → Settings → Video to enable Local light shadows');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.SF?.ctx?.screenManager?.top?.() === 'pause', null, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click({ timeout: 30_000 });
  await page.waitForFunction(() => window.SF?.ctx?.screenManager?.top?.() === 'settings', null, { timeout: 30_000 });
  await page.getByRole('tab', { name: 'Video', exact: true }).click({ timeout: 30_000 });
  const row = page.locator('#screens [data-screen="settings"] .k-row').filter({ hasText: 'Local light shadows' });
  const on = row.locator('.k-word[data-action="on"]');
  await on.waitFor({ state: 'visible', timeout: 30_000 });
  if (await on.getAttribute('aria-pressed') === 'true') {
    throw new Error('Local light shadows was already on before the public enable click');
  }
  const toggleWallMs = Date.now();
  await page.evaluate(() => {
    const events = [];
    const pointer = [];
    const observePointer = (event) => {
      const row = [...document.querySelectorAll('#sf-settings-pane .k-row')]
        .find((node) => node.textContent.includes('Local light shadows'));
      const button = row?.querySelector('.k-word[data-action="on"]');
      const rect = button?.getBoundingClientRect();
      pointer.push({ type: event.type, x: event.clientX, y: event.clientY,
        targetTag: event.target?.tagName || null, targetAction: event.target?.dataset?.action || null,
        targetText: String(event.target?.textContent || '').trim().slice(0, 80),
        onConnected: button?.isConnected ?? null,
        onRect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        at: performance.now() });
    };
    for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, observePointer, true);
    const off = window.SF.bus.on('settings:changed', (payload) => {
      if (payload?.section === 'video') {
        const owner = window.SF?.registry?.get?.('render');
        events.push({ ...payload, at: performance.now(), pendingRoots: owner?._pendingDepthStageRoots?.size ?? null,
          scheduled: owner?._depthStageScheduled ?? null });
      }
    });
    window.__SF_PROFILE_SHADOW_SETTING_OBSERVER__ = { events, off, pointer, observePointer };
  });
  let capturedEvents;
  try {
    await on.click({ timeout: 30_000 });
    await page.waitForFunction(() => window.SF?.state?.settings?.video?.nocturneShadows === true,
      null, { timeout: 30_000 });
  } finally {
    const control = await row.evaluate((node) => ({
      text: node.textContent,
      buttons: [...node.querySelectorAll('button')].map((button) => ({
        text: button.textContent, action: button.dataset.action, pressed: button.getAttribute('aria-pressed'),
      })),
    }));
    capturedEvents = await page.evaluate(() => {
      const observer = window.__SF_PROFILE_SHADOW_SETTING_OBSERVER__;
      observer?.off?.();
      for (const type of ['pointerdown', 'pointerup', 'click']) document.removeEventListener(type, observer?.observePointer, true);
      return { settings: observer?.events || [], pointer: observer?.pointer || [] };
    });
    fs.writeFileSync(path.join(OUT_DIR, 'nocturne-shadow-setting-click.json'), JSON.stringify({
      before, after: await page.evaluate(readNocturneShadowRouteStateInPage), control, events: capturedEvents,
    }, null, 2));
  }
  const afterToggle = await page.evaluate(readNocturneShadowRouteStateInPage);
  if (afterToggle.shadowsEnabled !== true || !capturedEvents?.settings?.some((event) =>
    event.key === 'nocturneShadows' && event.value === true)) {
    throw new Error(`public shadow setting did not commit: ${JSON.stringify(afterToggle)}`);
  }
  log(`public setting enabled; observed pending depth roots=${afterToggle.pendingRoots}`);

  await page.locator('#screens [data-screen="settings"] .sf-back[data-action="back"]').click({ timeout: 30_000 });
  await page.waitForFunction(() => window.SF?.ctx?.screenManager?.top?.() === 'pause', null, { timeout: 30_000 });
  await page.keyboard.press('Escape');
  await waitForFlight(page, 30_000, 100);
  await page.waitForFunction((startTick) => {
    const owner = window.SF?.registry?.get?.('render');
    const pending = owner?._pendingDepthStageRoots;
    return window.SF?.state?.mode === 'flight'
      && Number(window.SF?.state?.tick) > startTick
      && owner?._depthStageScheduled !== true
      && (!pending || pending.size === 0);
  }, before.tick, { timeout: 180_000, polling: 100 });
  const completionObservedWallMs = Date.now();
  const afterAdmission = await page.evaluate(readNocturneShadowRouteStateInPage);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const afterStage = await page.evaluate(readNocturneShadowRouteStateInPage);
  // The empty queue above establishes admission of the enabled setting's roots.
  // Normal flight may enqueue new world-residency roots while the next picture is
  // presented; those remain guarded by the same owner and do not undo that admission.
  if (afterStage.mode !== 'flight' || afterStage.shadowsEnabled !== true) {
    throw new Error(`enabled shadow setting did not survive resumed presentation: ${JSON.stringify(afterStage)}`);
  }
  const screenshot = path.join(OUT_DIR, 'nocturne-shadows-enabled-flight.png');
  await page.screenshot({ path: screenshot, timeout: 15_000 });
  const result = { before, afterToggle, afterAdmission, afterStage, toggleWallMs, completionObservedWallMs,
    screenshot: path.relative(ROOT, screenshot).replace(/\\/g, '/') };
  log(`guarded depth stage settled; unused programs=${afterStage.unusedPrograms}; enabled look ${result.screenshot}`);
  return result;
}

/** The Crucible button's own route (default kit, fixed seed); every armory draft is answered with 'keep'. */
async function launchCrucible(page) {
  if (SWARM_ROUND === 1 && PERF_ARMS.length > 0 && !baselineSourceOverlay) {
    const step = (name, ok, detail) => log(`public Swarm ${name} ${ok ? 'ok' : 'failed'} ${detail || ''}`);
    await bootToMenu(page, new URL('/', page.url()).href, step);
    await crucibleToArmory(page, { ruleset: 'swarm', seed: 4242 }, step);
    await waitForPreparationLaunch(page, { timeoutMs: 150_000 });
    const launch = await armoryLaunchWord(page);
    if (!launch) throw new Error('Swarm preparation has no round-one launch action');
    await clickText(page, launch, { timeout: 30_000 });
    return;
  }
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: 150_000 });
  if (SWARM_ROUND !== null) {
    await page.waitForFunction(() => {
      const ui = window.SF.registry?.get?.('ui');
      return (ui?.screenManager || ui?.manager)?.hasScreen?.('crucibleDraft');
    }, null, { timeout: 150_000 });
  }
  const launched = await page.evaluate(async ({ gauntlet, round }) => {
    const launch = await import('/src/ui/crucibleLaunch.js');
    const setup = launch.crucibleSetupFor({
      seed: 4242, ruleset: gauntlet ? 'scored' : undefined, startWave: round ?? 1,
    });
    if (!setup || !setup.ok) return false;
    const access = window.SF.state.settings?.accessibility;
    if (round !== null && access) access.firstLightOffered = true;
    if (round == null || round === 1) {
      window.__SF_PROFILE_DRAFT_ANSWER__ = setInterval(() => {
        const st = window.SF && window.SF.state;
        if (st && st.run && st.run.phase === 'draft') window.SF.bus.emit('run:draftPickRequested', { offerId: null });
      }, 250);
    }
    return launch.requestCrucibleRun(window.SF.bus, setup.value, setup.ruleset) !== false;
  }, { gauntlet: GAUNTLET, round: SWARM_ROUND });
  if (!launched) throw new Error('Crucible run did not launch');
  log(`Crucible run requested (seed 4242, default kit, round ${SWARM_ROUND ?? 1})`);
  if (SWARM_ROUND > 1) {
    await waitForPreparationLaunch(page, { round: SWARM_ROUND, timeoutMs: 150_000 });
    await clickText(page, `Launch round ${SWARM_ROUND}`, { timeout: 30_000 });
    log(`Crucible preparation accepted Launch round ${SWARM_ROUND} click`);
  }
}

/** Rebind only the diagnostic recorder after flight is real; both source arms share this delay. */
async function installProfileFootageSource(page) {
  const status = await page.evaluate(async ({ captureSource, startDelayMs }) => {
    const module = await import('/src/ui/screens/flightFootage.js');
    const active = module.installFlightFootage(window.SF.bus, {
      stateOf: () => window.SF.state,
      startDelayMs,
      ...(captureSource === 'default' ? {} : { captureSource }),
    });
    return active?.status?.() || { installed: false, requestedCaptureSource: captureSource, captureSource: null };
  }, { captureSource: requestedFootageSource, startDelayMs: FOOTAGE_OPENING_DELAY_MS });
  log(`flight footage source requested=${requestedFootageSource} actual=${status.captureSource || 'pending'} openingDelayMs=${FOOTAGE_OPENING_DELAY_MS}`);
  return status;
}

// This is serialized into page.evaluate, so keep it self-contained instead of importing a Node
// helper through a served source overlay. It only reads the already-retained recorder ring.
async function readPresentedFootageRingInPage() {
  const module = await import('/src/ui/screens/flightFootage.js');
  const active = module.getFlightFootage();
  if (!active) return { installed: false };
  const frames = active.ring.frames;
  const last = frames.at(-1);
  return {
    installed: true,
    ...active.status(),
    frames: frames.map(frame => ({ tick: frame.tick, width: frame.width, height: frame.height })),
    lastTick: last?.tick ?? null,
    lastBytes: last?.byteSize ?? last?.blob?.size ?? last?.encoded?.byteLength
      ?? last?.encoded?.data?.byteLength ?? 0,
  };
}

// Pixel work runs only after the cadence window has stopped. The capture itself happened at the
// existing successful-present hook and its bounded worker/codec pipeline; this reads small
// thumbnails from those retained frames and never asks WebGL for a fresh readback.
async function decodePresentedFootageSamplesInPage({ ticks = [], lastTick = null } = {}) {
  const module = await import('/src/ui/screens/flightFootage.js');
  const codec = await import('/src/ui/screens/footageVideoCodec.js');
  const active = module.getFlightFootage();
  if (!active) return { installed: false, samples: [], decodeFailures: 0, lastDecoded: null };
  const frames = active.ring.frames;
  const frameByTick = new Map(frames.map(frame => [frame.tick, frame]));
  const last = frameByTick.get(lastTick) || frames.at(-1) || null;
  let canvas = null;
  let context = null;
  let thumbnailError = null;
  try {
    canvas = typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(32, 18)
      : Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
    context = canvas.getContext('2d', { willReadFrequently: true }) || canvas.getContext('2d');
    if (!context) throw new Error('2D thumbnail context unavailable');
  } catch (error) { thumbnailError = String(error); }
  const signature = data => {
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let index = 0; index < data.length; index += 4) {
      a = Math.imul(a ^ data[index], 0x01000193);
      a = Math.imul(a ^ data[index + 1], 0x01000193);
      a = Math.imul(a ^ data[index + 2], 0x01000193);
      b = Math.imul(b ^ data[index], 0x85ebca6b);
      b = Math.imul(b ^ data[index + 1], 0xc2b2ae35);
      b = Math.imul(b ^ data[index + 2], 0x27d4eb2f);
    }
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
  };
  let lastDecoded = null;
  let decodeFailures = 0;
  const samples = [];
  const decode = async (frame, includePixels) => {
    const blob = await codec.decodeFootageFrameToBlob(frame);
    if (!blob) throw new Error('frame codec returned no blob');
    const bitmap = await createImageBitmap(blob);
    try {
      if (!includePixels) return { width: bitmap.width, height: bitmap.height };
      if (!context) throw new Error(thumbnailError || '2D thumbnail context unavailable');
      context.drawImage(bitmap, 0, 0, 32, 18);
      const pixels = context.getImageData(0, 0, 32, 18).data;
      return { width: bitmap.width, height: bitmap.height, signature: signature(pixels) };
    } finally { bitmap.close(); }
  };
  try {
    if (last) {
      try { lastDecoded = await decode(last, false); }
      catch (error) { lastDecoded = { error: String(error) }; }
    }
    for (const tick of ticks) {
      const frame = frameByTick.get(tick);
      if (!frame) { decodeFailures++; samples.push({ tick, error: 'frame no longer in recorder ring' }); continue; }
      try { samples.push({ tick, ...(await decode(frame, true)) }); }
      catch (error) { decodeFailures++; samples.push({ tick, error: String(error) }); }
    }
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  return { installed: true, samples, decodeFailures, lastDecoded };
}

function installPerfArmInPage({ name, factor }) {
  const { bus, registry, state } = window.SF;
  const owner = registry.get('render');
  const renderer = owner.renderer;
  const video = state.settings.video;
  const pixelRatioBefore = renderer.getPixelRatio();
  const shadowsWereOff = video.shadows === false && video.nocturneShadows === false;
  let skippedDraws = 0;
  let restore = () => {};
  switch (name) {
    case 'hide-hud': {
      const style = document.createElement('style');
      style.textContent = '#gl-canvas ~ :not(script,style,link,template) { display: none !important; }';
      document.head.append(style);
      restore = () => style.remove();
      break;
    }
    case 'no-post': {
      const previous = owner._selectPostRoute;
      const fallbackReason = owner._postNativeFallbackReason;
      // A bloom settings toggle keeps the full-screen composite. Select the native draw path.
      owner._selectPostRoute = () => 'straight';
      restore = () => {
        owner._selectPostRoute = previous;
        owner._postNativeFallbackReason = fallbackReason;
      };
      break;
    }
    case 'no-shadows': {
      const changed = ['shadows', 'nocturneShadows'].filter(key => video[key] !== false);
      const original = changed.map(key => video[key]);
      const update = (key, value) => {
        video[key] = value;
        bus.emit('settings:changed', { section: 'video', key, persist: false, source: 'profile-probe' });
      };
      for (const key of changed) update(key, false);
      restore = () => changed.forEach((key, index) => update(key, original[index]));
      break;
    }
    case 'skip-render': {
      const previous = renderer.render;
      renderer.render = () => { skippedDraws++; };
      restore = () => { renderer.render = previous; };
      break;
    }
    default:
      if (factor) {
        const previous = renderer.setPixelRatio;
        renderer.setPixelRatio = function (ratio) { return previous.call(this, ratio * factor); };
        restore = () => {
          renderer.setPixelRatio = previous;
          owner._applySize();
        };
        // The same resize owner fits all post targets to the diagnostic drawing buffer.
        owner._applySize();
      }
  }
  const tasks = [];
  let observer = null;
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
    observer = new PerformanceObserver(list => tasks.push(...list.getEntries()));
    observer.observe({ type: 'longtask' });
  }
  window.__SF_PROFILE_ARM__ = {
    read() {
      const live = window.SF.state;
      const player = live.entities.get(live.playerId);
      const gl = renderer.getContext();
      return {
        mode: live.mode, phase: live.run?.phase ?? null,
        round: live.run?.kind === 'survival' ? live.run.wave : null,
        timeScale: live.timeScale, sector: live.world.currentSectorId, tick: live.tick,
        entityCount: live.entities.size, position: player ? [player.pos.x, player.pos.z] : null,
        viewport: [innerWidth, innerHeight], buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        pixelRatioBefore, pixelRatio: renderer.getPixelRatio(), postRoute: owner._lastRenderPath,
        shadowsWereOff, shadows: video.shadows, nocturneShadows: video.nocturneShadows,
        hudHidden: getComputedStyle(document.querySelector('#ui-root')).display === 'none',
        skippedDraws,
      };
    },
    longTaskCount(from, to) {
      if (!observer) return null;
      tasks.push(...observer.takeRecords());
      return tasks.filter(entry => entry.startTime >= from && entry.startTime < to).length;
    },
    cleanup() {
      observer?.disconnect();
      restore();
      delete window.__SF_PROFILE_ARM__;
    },
  };
}

function analyzeExperimentTrace(traceFile) {
  const events = decodeTraceEvents(fs.readFileSync(traceFile));
  let fromUs = Infinity, toUs = -Infinity;
  const durations = new Map();
  for (const event of events) {
    if (event.ph === 'M' || !Number.isFinite(event.ts) || event.ts <= 0) continue;
    fromUs = Math.min(fromUs, event.ts);
    toUs = Math.max(toUs, event.ts + (event.dur || 0));
    if (event.ph === 'X' && event.dur > 0) {
      durations.set(event.name, (durations.get(event.name) || 0) + event.dur);
    }
  }
  const summary = summarizeMainThread(events, { windows: [{ id: 'steady flight', fromUs, toUs }] });
  const topInclusiveEvents = [...durations.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const rows = topInclusiveEvents.map(([name, us]) => `| ${(us / 1000).toFixed(1)} | \`${name}\` |`);
  fs.writeFileSync(path.join(OUT_DIR, 'trace-summary.md'), [
    renderTraceSummaryMarkdown(summary),
    '## Largest total event durations', '', 'Inclusive duration can count nested events and parallel threads.',
    '', '| Total ms | Event |', '|---:|---|', ...rows, '',
  ].join('\n'));
  fs.writeFileSync(path.join(OUT_DIR, 'trace-summary.json'), JSON.stringify({ ...summary, topInclusiveEvents }, null, 1));
}

async function runPerfExperiments(page, cdp, seed) {
  const rows = [];
  const holdThrust = !HOLD_STILL;
  const columns = [
    ['fps', 'rAF fps'],
    ['worldSubmitFps', 'World submits/s'],
    ['frameP95Ms', 'rAF gap p95 ms'],
    ['frameP99Ms', 'rAF gap p99 ms'],
    ['hitchesOver100Per10s', 'Gaps >100 ms / 10 s'],
    ['idlePct', 'Idle %'],
    ['simWallRatio', 'Sim / wall'],
    ['longTasks', 'Long tasks'],
  ];
  const metrics = columns.map(([key]) => key);
  const powerStateStart = await captureHostPowerState(page);
  const gpu = await page.evaluate(() => {
    const gl = window.SF.state.render.renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null;
  });
  for (const [index, arm] of PERF_ARMS.entries()) {
    const traced = TRACE && index === PERF_ARMS.length - 1;
    log(`experiment ${index + 1}/${PERF_ARMS.length}: ${arm.name}${traced ? ' with trace' : ''}`);
    await page.evaluate(installPerfArmInPage, arm);
    let start, end, cadence, longTasks, profile;
    try {
      // Separate switch setup (including target resize) from the timed window.
      await page.waitForTimeout(1000);
      start = await page.evaluate(() => window.__SF_PROFILE_ARM__.read());
      const traceCategories = traced ? await startTrace(cdp) : null;
      await cdp.send('Profiler.start');
      await page.evaluate(installGameCadenceProbe);
      if (holdThrust) await page.keyboard.down('KeyW');
      await page.waitForTimeout(WINDOW_MS);
      ({ cadence, longTasks } = await page.evaluate(() => {
        const record = window.__SF_GAME_CADENCE__.stop();
        const arm = window.__SF_PROFILE_ARM__;
        return { cadence: record, longTasks: arm.longTaskCount(record.started, record.ended) };
      }));
      profile = (await cdp.send('Profiler.stop')).profile;
      if (traced) {
        const traceFile = await stopTraceToFile(cdp, OUT_DIR, traceCategories);
        deferredTraceAnalyses.push(() => analyzeExperimentTrace(traceFile));
      }
      end = await page.evaluate(() => window.__SF_PROFILE_ARM__.read());
    } finally {
      if (holdThrust) await page.keyboard.up('KeyW').catch(() => {});
      await page.evaluate(() => window.__SF_PROFILE_ARM__?.cleanup()).catch(() => {});
    }
    const { browserFps: fps, worldSubmitFps, callbackGaps, activeMs, simWallRatio } = summarizeGameCadence(cadence);
    const summary = summarizeProfile(profile, profileIndex(profile));
    const percent = micros => summary.totalMicros > 0 ? 100 * micros / summary.totalMicros : null;
    const applied = arm.name === 'hide-hud' ? end.hudHidden
      : arm.name === 'no-post' ? end.postRoute === 'straight'
      : arm.name === 'no-shadows' ? end.shadows === false && end.nocturneShadows === false
      : arm.name === 'skip-render' ? end.skippedDraws > start.skippedDraws
      : arm.factor ? Math.abs(end.pixelRatio / end.pixelRatioBefore - arm.factor) < 0.01 : true;
    const sameFlight = start.mode === 'flight' && end.mode === 'flight'
      && start.sector === end.sector && start.round === end.round
      && start.timeScale > 0 && end.timeScale > 0
      && (start.round === null || (start.phase === 'active' && end.phase === 'active'))
      && (SWARM_ROUND === null || end.round === SWARM_ROUND);
    const row = { name: arm.name, traced, applied, sameFlight, start, end, fps, worldSubmitFps,
      frameP95Ms: callbackGaps.p95, frameP99Ms: callbackGaps.p99, callbackGaps,
      hitchesOver100Per10s: activeMs > 0 ? callbackGaps.over100 * 10_000 / activeMs : null,
      idlePct: percent(summary.buckets.idle), simWallRatio, longTasks,
      topSelf: summary.self.slice(0, 3).map(({ node, micros }) => ({
        owner: nodeLabel(node), pct: percent(micros),
      })),
    };
    rows.push(row);
    fs.writeFileSync(path.join(OUT_DIR, `arm-${String(index + 1).padStart(2, '0')}.cpuprofile`), JSON.stringify(profile));
    const results = Object.fromEntries(metrics.map(key => [key, row[key]]));
    log(`experiment result: ${JSON.stringify({ name: arm.name, ...results, applied, sameFlight })}`);
    if (!sameFlight) break;
  }
  const sourceDigestAfter = await digestServedSourcePaths();
  const sourceStable = sourceDigest === sourceDigestAfter;
  const complete = rows.length === PERF_ARMS.length && rows.every(row => row.applied && row.sameFlight) && sourceStable;
  const meta = {
    seed, swarmRound: SWARM_ROUND, sourceDigest, sourceDigestAfter, sourceStable, probeDigest,
    profileCommit: repositoryCommit, windowMs: WINDOW_MS, holdThrust, displayHz, gpu, complete,
    sourceOverlay: sourceOverlayMetadata(),
    powerState: { start: powerStateStart, end: await captureHostPowerState(page) },
  };
  for (const [index, row] of rows.entries()) {
    const before = rows[index - 1], after = rows[index + 1];
    if (row.name === 'baseline' || !row.applied || !row.sameFlight
      || before?.name !== 'baseline' || after?.name !== 'baseline'
      || !before.sameFlight || !after.sameFlight || before.traced || after.traced
      || before.end.sector !== row.end.sector || after.end.sector !== row.end.sector
      || before.end.round !== row.end.round || after.end.round !== row.end.round || !sourceStable) continue;
    row.deltaFromNeighborMean = Object.fromEntries(metrics.map(key => [
      key, [row[key], before[key], after[key]].every(Number.isFinite)
        ? row[key] - (before[key] + after[key]) / 2 : null,
    ]));
  }
  fs.writeFileSync(path.join(OUT_DIR, 'experiments.json'), JSON.stringify({ meta, rows }, null, 1));
  const fmt = number => Number.isFinite(number) ? number.toFixed(2) : '—';
  fs.writeFileSync(path.join(OUT_DIR, 'report.md'), [
    '# Main-thread flight experiments', '',
    `Seed ${seed}, ${WINDOW_MS} ms per arm, ${holdThrust ? 'held thrust' : 'no flight input'}. ${complete ? 'Complete.' : 'Incomplete.'}`,
    'Windows share one flight, so world state can evolve. See start/end snapshots in experiments.json.',
    ...(rows.some(row => row.name === 'no-shadows' && row.start.shadowsWereOff)
      ? ['Both shadow settings were already off when the no-shadows arm began.'] : []),
    '', `| Arm | ${columns.map(([, label]) => label).join(' | ')} | Top self time |`,
    `|---|${'---:|'.repeat(columns.length)}---|`,
    ...rows.map(row => `| ${row.name} | ${metrics.map(key => fmt(row[key])).join(' | ')} | ${row.topSelf.map(item => `${item.owner} (${fmt(item.pct)}%)`).join(', ')} |`),
    '', '## Differences from neighboring baselines', '',
    `| Arm | ${columns.map(([, label]) => `Δ ${label}`).join(' | ')} |`,
    `|---|${'---:|'.repeat(columns.length)}`,
    ...rows.filter(row => row.deltaFromNeighborMean).map(row => (
      `| ${row.name} | ${metrics.map(key => fmt(row.deltaFromNeighborMean[key])).join(' | ')} |`
    )), '',
  ].join('\n'));
  if (!complete) process.exitCode = 1;
}

async function prepareSteadyEvalWorkload(page, evalFile = EVAL_FILE) {
  const source = fs.readFileSync(path.resolve(evalFile), 'utf8');
  const heldKey = process.argv.includes('--eval-brake') ? 'Digit0' : EVAL_THRUST ? 'KeyW' : null;
  const turnKey = process.argv.includes('--eval-turn') ? 'KeyD' : null;
  let screenshotSequence = 0;
  await page.exposeBinding('__sfProfileScreenshot', async (_source, label) => {
    if (typeof label !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(label)) {
      throw new Error('Screenshot label must be 1–48 letters, digits, underscores or hyphens');
    }
    const filename = `eval-${String(++screenshotSequence).padStart(3, '0')}-${label}.png`;
    await page.screenshot({ path: path.join(OUT_DIR, filename), timeout: 15_000 });
    return { path: path.relative(ROOT, path.join(OUT_DIR, filename)).replace(/\\/g, '/') };
  });
  if (turnKey) await page.exposeBinding('__sfProfileReleaseTurn', () => page.keyboard.up(turnKey));
  return async () => {
    log(`running ${evalFile} in the page`);
    try {
      if (EVAL_FIRE) {
        const point = await page.locator('#gl-canvas').evaluate(canvas => {
          const box = canvas.getBoundingClientRect();
          for (const [u, v] of [[0.5, 0.52], [0.53, 0.6], [0.57, 0.61], [0.46, 0.5]]) {
            const x = box.left + box.width * u, y = box.top + box.height * v;
            if (document.elementFromPoint(x, y) === canvas) return { x, y };
          }
          return null;
        });
        if (!point) throw new Error('Flight canvas is covered at every fire aim point');
        await page.mouse.move(point.x, point.y);
      }
      if (heldKey) await page.keyboard.down(heldKey);
      if (turnKey) await page.keyboard.down(turnKey);
      if (EVAL_FIRE) await page.mouse.down();
      return await page.evaluate(source);
    } finally {
      if (EVAL_FIRE) await page.mouse.up().catch(() => {});
      if (turnKey) await page.keyboard.up(turnKey).catch(() => {});
      if (heldKey) await page.keyboard.up(heldKey).catch(() => {});
      await page.evaluate(() => {
        delete window.__sfProfileScreenshot;
        delete window.__sfProfileReleaseTurn;
      }).catch(() => {});
    }
  };
}

async function writeSteadyEvalResult(page, result, { launchedSeed, expectedSeed, powerStateStart, powerStateEnd, observer }) {
  fs.writeFileSync(path.join(OUT_DIR, 'eval-result.json'), JSON.stringify(result, null, 1), 'utf8');
  const sourceDigestAfter = await digestServedSourcePaths();
  const evalIdentity = await page.evaluate(() => {
    const state = window.SF.state;
    const gl = state.render?.renderer?.getContext();
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      userAgent: navigator.userAgent, gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
      viewport: [innerWidth, innerHeight], buffer: [gl?.drawingBufferWidth, gl?.drawingBufferHeight],
      settings: JSON.parse(JSON.stringify(state.settings || {})),
    };
  });
  fs.writeFileSync(path.join(OUT_DIR, 'eval-metadata.json'), JSON.stringify({
    ...evalIdentity, sourceDigest, sourceDigestAfter, sourceStable: sourceDigest === sourceDigestAfter,
    powerState: { start: powerStateStart, end: powerStateEnd ?? await captureHostPowerState(page) },
    sourceOverlay: sourceOverlayMetadata(),
    probeDigest, displayHz, seed: launchedSeed, requestedSeed: expectedSeed,
    domainProfileRequested: requestedDomainProfile,
    domainProfileActual: await page.evaluate(() => window.SF?.simLaneDiag?.()?.domainProfile || 'station')
      .catch(() => 'station'),
    mode: RACING ? 'racing' : GAUNTLET ? 'gauntlet' : CRUCIBLE ? 'swarm' : 'adventure',
    observer, evalFile: EVAL_FILE,
  }, null, 1));
  log(`eval result: ${JSON.stringify(result).slice(0, 3000)}`);
}

async function runSteadyFlightProfile(page, cdp) {
  await installFlightFailureObserver(page, { timeoutMs: 150_000 });
  try {
    // racingToFlight owns a six-minute readiness deadline. Race it against the same event-aware
    // reader so a real start failure exits immediately without shortening the genuine route wait.
    if (RACING) {
      const step = (name, ok, detail) => log(`${name}: ${ok} ${detail}`);
      await installFirstLightPromptHandler(page, step);
      const flightWaitAbort = new AbortController();
      const route = racingToFlight(page, step);
      try {
        await Promise.race([
          route.then(() => Date.now()),
          waitForFlight(page, 600_000, 1000, { signal: flightWaitAbort.signal }),
        ]);
      } finally {
        // Promise.race does not cancel the losing reader. Abort its poll as soon as the route
        // settles so a rejected route cannot keep evaluating a closing page for six minutes.
        flightWaitAbort.abort();
      }
    } else {
      if (CRUCIBLE || GAUNTLET) await launchCrucible(page);
      else await clickNewGameAndLaunch(page);
      await waitForFlight(page, 180_000, 1000);
    }
  } finally {
    await disposeFlightFailureObserver(page);
  }
  const launchedSeed = await readLaunchedRunSeed(page);
  const expectedSeed = CRUCIBLE || GAUNTLET ? 4242 : RACING ? null : FIXED_SEED;
  if (expectedSeed != null && launchedSeed !== expectedSeed) throw new Error(`Universe seed mismatch: requested ${expectedSeed}, launched ${launchedSeed}`);
  log(`authoritative launched seed ${launchedSeed}`);
  if (SWARM_ROUND !== null || ((CRUCIBLE || GAUNTLET) && PERF_ARMS.length)) {
    await page.waitForFunction(round => {
      const state = window.SF?.state;
      return state?.mode === 'flight' && state.run?.phase === 'active' && state.run.wave === round;
    }, SWARM_ROUND ?? 1, { timeout: 150_000 });
  }
  await installProfileFootageSource(page);
  if (SETTLE_MS > 0) { log(`flying ${SETTLE_MS} ms before the profile window`); await page.waitForTimeout(SETTLE_MS); }
  if (TRAVEL_MS > 0) {
    log(`held-thrust travel ${TRAVEL_MS} ms before the profile window`);
    await page.keyboard.down('KeyW');
    try { await page.waitForTimeout(TRAVEL_MS); }
    finally { await page.keyboard.up('KeyW').catch(() => {}); }
  }
  if (PERF_ARMS.length) return runPerfExperiments(page, cdp, launchedSeed);
  if (EVAL_FILE && !PROFILE_EVAL) {
    const powerStateStart = await captureHostPowerState(page);
    const evalWorkload = await prepareSteadyEvalWorkload(page);
    const result = await evalWorkload();
    await writeSteadyEvalResult(page, result, {
      launchedSeed, expectedSeed, powerStateStart, observer: 'same-flight-eval',
    });
    fs.writeFileSync(path.join(OUT_DIR, 'report.md'), ['# Eval run', '', 'See eval-result.json.', ''].join('\n'), 'utf8');
    return;
  }
  const evalWorkload = PROFILE_EVAL ? await prepareSteadyEvalWorkload(page) : null;

  await page.evaluate(() => {
    window.__SF_PROFILE_LONGTASKS__ = [];
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__SF_PROFILE_LONGTASKS__.push({ startTime: entry.startTime, duration: entry.duration });
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
      window.__SF_PROFILE_LONGTASK_OBSERVER__ = observer;
    } catch { /* longtask observation is best-effort */ }
  });

  if (GPU_TIMERS) {
    const gpuOn = await page.evaluate(() => {
      const timers = window.SF?.state?.render?.gpuTimers;
      if (!timers || typeof timers.setEnabled !== 'function') return 'no gpuTimers on state.render';
      timers.setEnabled(true);
      return timers.getCapability ? JSON.stringify(timers.getCapability()) : 'enabled';
    }).catch((error) => String(error));
    log(`gpu timers: ${gpuOn}`);
  }
  const powerStateStart = await captureHostPowerState(page);
  log(evalWorkload ? `profiling ${EVAL_FILE} in steady flight`
    : `profiling ${WINDOW_MS} ms of ${HOLD_STILL ? 'no-input' : 'held-thrust'} flight`);
  const traceCategories = TRACE ? await startTrace(cdp) : null;
  const machineStart = os.cpus();
  const identity = await page.evaluate(() => {
    const st = window.SF.state;
    const gl = st.render?.renderer?.getContext();
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      userAgent: navigator.userAgent, gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
      viewport: [innerWidth, innerHeight], buffer: [gl?.drawingBufferWidth, gl?.drawingBufferHeight],
      settings: JSON.parse(JSON.stringify(st.settings || {})), simLane: window.SF.simLaneDiag ? 'worker' : 'main',
      domainProfileActual: window.SF.simLaneDiag?.()?.domainProfile || 'station',
    };
  });
  if (!CADENCE_ONLY) await cdp.send('Profiler.start');
  const workerProfiler = WORKER_PROFILE ? await startSimulationWorkerProfile(cdp) : null;
  // Attaching a Worker profiler can pause its startup. Arm the measurement only
  // after diagnostic setup, so that setup is not reported as a gameplay freeze.
  const readFlightClock = () => {
    const sf = window.SF;
    const render = sf?.state?.render;
    const bloom = sf?.registry?.get('render')?.bloom?.diagnostics?.();
    return {
      mainTimeScale: sf?.state?.timeScale,
      diagnostics: sf?.simLaneDiag?.() || null,
      presentation: {
        effectiveFrameCap: render?.frameCap ?? null,
        dynamicResolutionScale: render?.dynResScale ?? null,
        rasterReliefScale: render?.hitchReliefScale ?? null,
        hitchReliefLevel: render?.hitchReliefLevel ?? 0,
        bloomLevels: bloom?.levels ?? null,
        postStyle: bloom ? { grade: bloom.grade, vignette: bloom.vignette, toe: bloom.toe, grain: bloom.grain } : null,
      },
    };
  };
  const clockStart = await page.evaluate(readFlightClock);
  await page.evaluate(installGameCadenceProbe);
  let evalResult, evalFailure;
  if (evalWorkload) {
    if (TRACE) await page.evaluate(() => { performance.mark('sf-eval-workload-start'); });
    try {
      evalResult = await evalWorkload();
    } catch (error) {
      // Retain the capture when the workload fails, then report the original failure.
      evalFailure = error;
    }
  } else {
    if (!HOLD_STILL) await page.keyboard.down('KeyW');
    try {
      await page.waitForTimeout(WINDOW_MS);
    } finally {
      if (!HOLD_STILL) await page.keyboard.up('KeyW').catch(() => {});
    }
  }
  const cadence = await page.evaluate(({ gpuTimers, markEvalEnd }) => {
    if (markEvalEnd) performance.mark('sf-eval-workload-end');
    const record = window.__SF_GAME_CADENCE__.stop();
    if (gpuTimers) window.SF.state.render.gpuTimers?.pauseSubmissions();
    return record;
  }, { gpuTimers: GPU_TIMERS, markEvalEnd: Boolean(evalWorkload && TRACE) });
  const summaryCadence = summarizeGameCadence(cadence);
  const activeCadenceRows = (cadence.rows || []).filter(row => row.mode === 'flight'
    && row.timeScale > 0 && Number.isSafeInteger(row.tick));
  const measuredStartTick = activeCadenceRows[0]?.tick ?? null;
  const measuredEndTick = activeCadenceRows.at(-1)?.tick ?? null;
  const clockEnd = await page.evaluate(readFlightClock);
  // PERF-02 follow-up: the metric under judgment is the per-reply main-thread apply cost inside
  // this exact cadence window. frameTruth's replies ring is the retained per-reply ledger —
  // applyMs is stamped by the lane's timed apply wrapper, and ring wallMs is relative to
  // recorder start — so it resolves applyTickReply's p95 without a second instrument.
  const replyApply = await page.evaluate(({ started, ended }) => {
    const ft = window.SF?.state?.frameTruth || window.__SF_FRAME_TRUTH__;
    const ring = ft?.replies;
    if (!ring || !Number.isInteger(ring.count) || !Number.isInteger(ring.size)
      || !Number.isFinite(ft.startedAtMs)) return null;
    const start = (ring.write - ring.count + ring.size) % ring.size;
    const out = { count: 0, applyMs: [], steps: [], journalRecords: [], workMs: [] };
    for (let i = 0; i < ring.count; i++) {
      const idx = (start + i) % ring.size;
      const wall = ft.startedAtMs + ring.columns.wallMs[idx];
      if (wall < started || wall > ended) continue;
      out.count++;
      out.applyMs.push(ring.columns.applyMs[idx]);
      out.steps.push(ring.columns.steps[idx]);
      out.journalRecords.push(ring.columns.journalRecords[idx]);
      out.workMs.push(ring.columns.workMs[idx]);
    }
    return out;
  }, { started: cadence.started, ended: cadence.ended }).catch(() => null);
  const machineEnd = os.cpus();
  const totals = cpus => cpus.reduce((out, cpu) => {
    out.idle += cpu.times.idle;
    out.total += Object.values(cpu.times).reduce((a, b) => a + b, 0);
    return out;
  }, { idle: 0, total: 0 });
  const beginCpu = totals(machineStart), endCpu = totals(machineEnd);
  const powerStateEnd = await captureHostPowerState(page);
  const metadata = {
    ...identity, cpu: machineStart[0]?.model, platform: process.platform, displayHz,
    powerState: { start: powerStateStart, end: powerStateEnd },
    hostBusyPct: 100 * (1 - (endCpu.idle - beginCpu.idle) / (endCpu.total - beginCpu.total)),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(), sourceDigest, probeDigest,
    sourceOverlay: sourceOverlayMetadata(),
    mode: RACING ? 'racing' : GAUNTLET ? 'gauntlet' : CRUCIBLE ? 'swarm' : 'adventure',
    seed: launchedSeed, requestedSeed: expectedSeed,
    domainProfileRequested: requestedDomainProfile,
    domainProfileActual: identity.domainProfileActual,
    requestedFootageSource, footageOpeningDelayMs: FOOTAGE_OPENING_DELAY_MS,
    sampleMs: evalWorkload ? cadence.ended - cadence.started : WINDOW_MS,
    settleMs: SETTLE_MS, travelMs: TRAVEL_MS, holdThrust: evalWorkload ? EVAL_THRUST : !HOLD_STILL,
    ...(evalWorkload ? { evalFile: EVAL_FILE } : {}),
    clockStart, clockEnd,
    replyApply: replyApply ? {
      count: replyApply.count,
      applyMs: distribution(replyApply.applyMs),
      steps: distribution(replyApply.steps),
      journalRecords: distribution(replyApply.journalRecords),
      workMs: distribution(replyApply.workMs),
    } : null,
    observer: (CADENCE_ONLY ? 'cadence-only' : `cpu-profile-${EFFECTIVE_SAMPLING_US}us`)
      + (TRACE ? '+trace' : '') + (TRACE_STACKS ? '+trace-stacks' : '')
      + (GPU_TIMERS ? '+gpu-timers' : '') + (WORKER_PROFILE ? '+worker-profile' : '')
      + (evalWorkload ? '+same-flight-eval' : ''),
  };
  fs.writeFileSync(path.join(OUT_DIR, 'cadence.json'), JSON.stringify({ metadata, summary: summaryCadence, raw: cadence }, null, 1));
  log(`game cadence: ${JSON.stringify(summaryCadence)}`);
  if (metadata.replyApply) log(`reply apply in window: ${JSON.stringify(metadata.replyApply)}`);
  const profile = CADENCE_ONLY ? null : (await cdp.send('Profiler.stop')).profile;
  if (workerProfiler) {
    const workerProfile = await workerProfiler.stop();
    fs.writeFileSync(path.join(OUT_DIR, 'worker.cpuprofile'), JSON.stringify(workerProfile));
    const summary = summarizeProfile(workerProfile, profileIndex(workerProfile));
    fs.writeFileSync(path.join(OUT_DIR, 'worker-profile.md'), [
      '# Simulation Worker profile', '', `Target: ${workerProfiler.targetUrl}`, '',
      ...entryTable(summary, 15), ...selfTable(summary, summary.self, 25, '## Top self time'),
      ...fileTable(summary, 15, '## Self time by source'),
    ].join('\n'));
  }
  if (TRACE) {
    const traceFile = await stopTraceToFile(cdp, OUT_DIR, traceCategories);
    deferredTraceAnalyses.push(() => {
      const events = decodeTraceEvents(fs.readFileSync(traceFile));
      let fromUs = Infinity, toUs = -Infinity;
      for (const event of events) if (event.ph !== 'M' && Number.isFinite(event.ts) && event.ts > 0) {
        fromUs = Math.min(fromUs, event.ts);
        toUs = Math.max(toUs, event.ts + (event.dur || 0));
      }
      if (evalWorkload) {
        const start = events.find(event => event.name === 'sf-eval-workload-start');
        const end = events.find(event => event.name === 'sf-eval-workload-end');
        if (start && end && end.ts > start.ts) {
          fromUs = start.ts;
          toUs = end.ts;
        } else {
          log('eval trace marks unavailable; summary uses the full recorded time range');
        }
      }
      const summary = summarizeMainThread(events, { windows: [{ id: evalWorkload ? 'eval flight' : 'steady flight', fromUs, toUs }] });
      fs.writeFileSync(path.join(OUT_DIR, 'trace-summary.json'), JSON.stringify(summary, null, 1));
      fs.writeFileSync(path.join(OUT_DIR, 'trace-summary.md'), renderTraceSummaryMarkdown(summary));
    });
  }
  if (evalWorkload && !evalFailure) {
    await writeSteadyEvalResult(page, evalResult, {
      launchedSeed, expectedSeed, powerStateStart, powerStateEnd, observer: metadata.observer,
    });
  }
  if (WORKER_COST) {
    const workerCost = await page.evaluate(async () => {
      const { laneRpc } = await import('/src/core/simLaneCommands.js');
      return laneRpc('probePerformance', {});
    });
    fs.writeFileSync(path.join(OUT_DIR, 'worker-cost.json'), JSON.stringify(workerCost, null, 1));
    log(`worker costs: ${JSON.stringify(workerCost)}`);
    const workerState = await page.evaluate(async () => {
      const { laneRpc } = await import('/src/core/simLaneCommands.js');
      return laneRpc('probeState', {});
    });
    fs.writeFileSync(path.join(OUT_DIR, 'worker-state.json'), JSON.stringify(workerState, null, 1));
  }

  const census = await page.evaluate(canvasCensusInPage).catch(() => []);
  const longTasks = await page.evaluate(() => window.__SF_PROFILE_LONGTASKS__ || []).catch(() => []);
  let postEvalFailure;
  if (POST_EVAL_FILE) {
    // The profile has stopped and GPU submissions are paused. Sample the live scene before
    // decoding retained footage, which can take longer than the rest of a combat round.
    try {
      const collectEvidence = await prepareSteadyEvalWorkload(page, POST_EVAL_FILE);
      const result = await collectEvidence();
      fs.writeFileSync(path.join(OUT_DIR, 'post-eval-result.json'), JSON.stringify({ file: POST_EVAL_FILE, result }, null, 1), 'utf8');
    } catch (error) {
      postEvalFailure = error;
    }
  }
  // Both production ring formats must still fill and decode. Decode after the timed window.
  const footageCapture = await page.evaluate(readPresentedFootageRingInPage)
    .catch((error) => ({ error: String(error) }));
  const footageFrames = Array.isArray(footageCapture?.frames) ? footageCapture.frames : [];
  const presentedFramesInWindow = footageFrames.filter(frame => Number.isSafeInteger(frame?.tick)
    && measuredStartTick != null && measuredEndTick != null
    && frame.tick >= measuredStartTick && frame.tick <= measuredEndTick);
  const selectedFootageFrames = footageCapture?.captureSource === 'presented'
    ? selectPresentedCanvasFrames(footageFrames, { startTick: measuredStartTick, endTick: measuredEndTick })
    : [];
  const decodedFootage = await page.evaluate(decodePresentedFootageSamplesInPage, {
    ticks: selectedFootageFrames.map(frame => frame.tick),
    lastTick: footageCapture?.lastTick ?? null,
  }).catch((error) => ({ error: String(error), samples: [], decodeFailures: selectedFootageFrames.length }));
  const canvasContent = summarizePresentedCanvasContent({
    captureSource: footageCapture?.captureSource,
    samples: decodedFootage?.samples,
    startTick: measuredStartTick,
    endTick: measuredEndTick,
    openingDelayMs: FOOTAGE_OPENING_DELAY_MS,
    decodeFailures: decodedFootage?.decodeFailures ?? selectedFootageFrames.length,
    eligibleFrameCount: footageCapture?.captureSource === 'presented' ? presentedFramesInWindow.length : 0,
    analysisCapped: footageCapture?.captureSource === 'presented'
      && presentedFramesInWindow.length > selectedFootageFrames.length,
  });
  const footage = {
    ...footageCapture,
    frames: undefined,
    decoded: decodedFootage?.lastDecoded ?? null,
    canvasContent,
  };
  log(`flight footage: ${JSON.stringify(footage)}`);
  metadata.footage = {
    requestedSource: requestedFootageSource,
    actualSource: footage?.captureSource ?? null,
    openingDelayMs: FOOTAGE_OPENING_DELAY_MS,
    decoded: footage?.decoded ?? null,
    canvasContent: footage?.canvasContent ?? null,
  };
  // Keep the original cadence payload, but publish the source and decode result beside it so an
  // A/B report cannot mistake a requested arm for the source the browser actually used.
  fs.writeFileSync(path.join(OUT_DIR, 'cadence.json'), JSON.stringify({ metadata, summary: summaryCadence, raw: cadence }, null, 1));
  if (GPU_TIMERS) {
    const report = await page.evaluate(async () => {
      const timers = window.SF?.state?.render?.gpuTimers;
      if (!timers || typeof timers.getReport !== 'function') return null;
      // Stop issuing queries before draining; otherwise each frame replaces the queries
      // just completed and the capture can never have a valid terminal state.
      const drain = await timers.drainPending({ timeoutMs: 2000,
        yieldFn: () => new Promise(resolve => setTimeout(resolve, 16)) });
      return { ...timers.getReport(), drain };
    }).catch(() => null);
    if (report) {
      fs.writeFileSync(path.join(OUT_DIR, 'gpu-timers.json'), JSON.stringify(report, null, 1), 'utf8');
      log(`gpu timers report: ${JSON.stringify(report).slice(0, 1800)}`);
    } else log('gpu timers: no report');
  }
  await page
    .evaluate(() => {
      try { window.__SF_PROFILE_LONGTASK_OBSERVER__?.disconnect(); } catch { /* already gone */ }
      delete window.__SF_PROFILE_LONGTASK_OBSERVER__;
      delete window.__SF_PROFILE_LONGTASKS__;
    })
    .catch(() => {});

  const summary = profile ? writeSteadyReport(profile, census, longTasks) : { entries: [], totalMicros: 0 };
  if (profile) fs.writeFileSync(path.join(OUT_DIR, 'profile.cpuprofile'), JSON.stringify(profile), 'utf8');
  else fs.writeFileSync(path.join(OUT_DIR, 'report.md'), '# Game cadence\n\n' + JSON.stringify({ metadata, summary: summaryCadence }, null, 2) + '\n');
  fs.appendFileSync(path.join(OUT_DIR, 'report.md'), `\n\n## Presented canvas content\n\n${formatPresentedCanvasContentSummary(canvasContent)}\n`, 'utf8');
  fs.writeFileSync(path.join(OUT_DIR, 'canvas-census.json'), JSON.stringify(census, null, 1), 'utf8');

  const top = summary.entries[0];
  log(`top-level owner: ${top ? `${top[0]} (${((100 * top[1]) / summary.totalMicros).toFixed(1)}%)` : 'none'}`);
  log(`long tasks in window: ${longTasks.length}`);
  if (evalFailure) throw evalFailure;
  if (postEvalFailure) throw postEvalFailure;
}

/** Main-thread self time per trace event, cut into the same windows as the stage table. */
function writeTraceSummary(traceFile, clockSyncWallMs, timeline, stages) {
  let events;
  try {
    events = decodeTraceEvents(fs.readFileSync(traceFile));
  } catch (error) {
    log(`trace unreadable (${error?.message}); no trace summary`);
    return;
  }
  const sync = events.find((event) => event.name === 'sf-clock-sync');
  if (!sync) { log('trace has no clock-sync mark; no trace summary'); return; }
  const toTrace = (wallMs) => sync.ts + (wallMs - clockSyncWallMs) * 1000;
  const windows = [{ id: 'New Game screen', fromUs: toTrace(timeline.newGameWallMs), toUs: toTrace(timeline.launchWallMs) }];
  const staged = [...stages].sort((a, b) => a.wallMs - b.wallMs);
  staged.forEach((stage, index) => {
    const next = staged[index + 1];
    windows.push({
      id: `loading: ${stage.id}`,
      fromUs: toTrace(stage.wallMs),
      toUs: toTrace(next ? next.wallMs : timeline.flightWallMs),
    });
  });
  windows.push({ id: 'first seconds of flight', fromUs: toTrace(timeline.flightWallMs), toUs: toTrace(timeline.endWallMs) });
  const summary = summarizeMainThread(events, { windows: windows.filter((w) => w.toUs > w.fromUs) });
  fs.writeFileSync(path.join(OUT_DIR, 'trace-summary.md'), renderTraceSummaryMarkdown(summary), 'utf8');
  log(`trace summary ${path.join(OUT_DIR, 'trace-summary.md')} (${events.length} events)`);
}

/** Live allocation sites from V8's sampling heap profiler, rolled up by function and by source file. */
async function writeHeapSampling(cdp, heapMarks) {
  // stopSampling returns the profile of objects still alive when it is called.
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const byFunction = new Map();
  const byFile = new Map();
  let total = 0;
  const shortUrl = (url) => String(url || '(native)').replace(/^.*\/(src|vendor|scripts)\//, '$1/').replace(/^.*SpaceFace\//, '');
  const walk = (node) => {
    const self = node.selfSize || 0;
    if (self > 0) {
      const frame = node.callFrame || {};
      const file = shortUrl(frame.url);
      const fn = `${frame.functionName || '(anonymous)'} @ ${file}:${(frame.lineNumber ?? 0) + 1}`;
      byFunction.set(fn, (byFunction.get(fn) || 0) + self);
      byFile.set(file, (byFile.get(file) || 0) + self);
      total += self;
    }
    for (const child of node.children || []) walk(child);
  };
  walk(profile.head);
  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([name, bytes]) => ({ name, mb: +(bytes / 1048576).toFixed(1) }));
  const result = { liveSampledMB: +(total / 1048576).toFixed(1), heapMarks, byFile: top(byFile, 25), byFunction: top(byFunction, 40) };
  fs.writeFileSync(path.join(OUT_DIR, 'heap-sampling.json'), JSON.stringify(result, null, 1), 'utf8');
  const rows = (list) => list.map((row) => `| ${row.mb} | \`${row.name}\` |`).join('\n');
  fs.writeFileSync(path.join(OUT_DIR, 'heap-sampling.md'), [
    '# Live heap by allocation site (V8 sampling profiler, 16 KB interval)', '',
    `Sampled live total: ${result.liveSampledMB} MB. JS heap at milestones: ${heapMarks.map((m) => `${m.label} ${m.usedMB} MB`).join(', ')}.`, '',
    '## By source file', '', '| MB | file |', '|---:|---|', rows(result.byFile), '',
    '## By function', '', '| MB | function |', '|---:|---|', rows(result.byFunction), '',
  ].join('\n'), 'utf8');
  log(`heap sampling: ${result.liveSampledMB} MB live sampled; ${heapMarks.map((m) => `${m.label} ${m.usedMB} MB`).join(', ')}`);
}

async function runLaunchProfile(page, cdp, profileNote) {
  let workerProfiler = null;
  let workerProfileTask = null;
  let workerProfileStopping = false;
  const workerProfileStatus = { requested: WORKER_PROFILE, captured: false, targetUrl: null,
    startedWallMs: null, stoppedWallMs: null, error: null };
  const startLaunchWorkerProfile = () => {
    if (!WORKER_PROFILE) return;
    workerProfileTask = (async () => {
      while (!workerProfileStopping) {
        try {
          workerProfiler = await startSimulationWorkerProfile(cdp);
          workerProfileStatus.targetUrl = workerProfiler.targetUrl;
          workerProfileStatus.startedWallMs = Date.now();
          return;
        } catch (error) {
          if (!String(error?.message || error).includes('Simulation worker CDP target unavailable')) {
            workerProfileStatus.error = String(error?.message || error);
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }
      workerProfileStatus.error = 'Simulation worker CDP target unavailable before profiling ended';
    })();
  };
  const stopLaunchWorkerProfile = async () => {
    workerProfileStopping = true;
    if (workerProfileTask) await workerProfileTask;
    if (!workerProfiler) return;
    const owned = workerProfiler;
    workerProfiler = null;
    try {
      const profile = await owned.stop();
      workerProfileStatus.stoppedWallMs = Date.now();
      fs.writeFileSync(path.join(OUT_DIR, 'worker.cpuprofile'), JSON.stringify(profile));
      const summary = summarizeProfile(profile, profileIndex(profile));
      fs.writeFileSync(path.join(OUT_DIR, 'worker-profile.md'), [
        '# Simulation Worker profile', '', `Target: ${owned.targetUrl}`, '',
        ...entryTable(summary, 20),
      ].join('\n'));
      workerProfileStatus.captured = true;
    } catch (error) {
      workerProfileStatus.error = String(error?.message || error);
    }
  };
  // window.SF and its bus exist only once boot finishes; the title screen's New Game button is the
  // public signal. Subscribing at domcontentloaded silently misses every loading stage.
  let warmup = null;
  if (WARM_SECOND_LAUNCH) {
    if (CRUCIBLE || GAUNTLET || RACING) throw new Error('--warm-second-launch is Adventure-only');
    warmup = await warmPublicLaunchAndReturnToTitle(page);
  } else {
    if (!(await waitForPublicNewGame(page))) {
      throw new Error('the title menu never showed New Game');
    }
    if (MENU_DWELL_MS > 0) {
      log(`reading the title menu for ${MENU_DWELL_MS} ms first`);
      await page.waitForTimeout(MENU_DWELL_MS);
    }
  }
  await installLaunchObservers(page);
  await installFlightFailureObserver(page, { timeoutMs: 60_000 });
  try {
  const heapMarks = [];
  const markHeap = async (label) => {
    const used = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize : null)).catch(() => null);
    heapMarks.push({ label, usedMB: used == null ? null : Math.round(used / 1048576) });
  };
  if (HEAP_SAMPLING) {
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 16384 });
    await markHeap('before New Game');
  }
  await cdp.send('Profiler.start');
  const traceCategories = TRACE ? await startTrace(cdp) : null;
  // One user-timing mark on both clocks: the trace's monotonic microseconds <-> Date.now().
  const clockSync = TRACE ? await page.evaluate(() => { performance.mark('sf-clock-sync'); return Date.now(); }) : null;
  const profileStartWallMs = Date.now();
  const hostStart = sampleHostResources();

  // The worker may already exist, or may be minted by Launch. Observe either case in
  // parallel: target discovery must never delay the trusted public click.
  startLaunchWorkerProfile();
  const newGameWallMs = Date.now();
  await openNewGameWithSeed(page);
  if (warmup) warmup.context = await compareWarmRendererContext(page);
  if (LAUNCH_DWELL_MS > 0) {
    await waitForButton(page, /^Launch$/i, 60_000);
    log(`staying ${LAUNCH_DWELL_MS} ms on the New Game screen before Launch`);
    await page.waitForTimeout(LAUNCH_DWELL_MS);
  }
  let linkLedgerReset = false;
  if (warmup) linkLedgerReset = await resetLinkBlockLedgerForMeasuredLaunch(page);
  const launchClick = await clickPublicLaunchButton(page);
  if (!launchClick && warmup) throw new Error('Launch control was not present for the measured warm run');
  if (!launchClick) log('no Launch button on this route; continuing');
  const launchWallMs = launchClick?.wallMs ?? Date.now();

  const flightWallMs = await waitForFlight(page, 240_000, 250);
  if (HEAP_SAMPLING) await markHeap('first flight frame');
  const atFlight = await page.evaluate(readGpuAndOpeningInPage).catch(() => null);
  log(`entered flight ${((flightWallMs - launchWallMs) / 1000).toFixed(1)} s after Launch; ${HOLD_STILL ? 'holding still' : 'holding thrust'} ${FLIGHT_TAIL_MS} ms`);

  const lateShadowEnable = LATE_ENABLE_NOCTURNE_SHADOWS
    ? await enableNocturneShadowsThroughPublicSettings(page)
    : null;

  if (!HOLD_STILL) await page.keyboard.down('KeyW');
  await page.waitForTimeout(FLIGHT_TAIL_MS);
  if (!HOLD_STILL) await page.keyboard.up('KeyW').catch(() => {});
  const { profile } = await cdp.send('Profiler.stop');
  const endWallMs = Date.now();
  await stopLaunchWorkerProfile();
  workerProfileStatus.coversLaunch = workerProfileStatus.captured
    && workerProfileStatus.startedWallMs <= launchWallMs;
  workerProfileStatus.coversFlightTail = workerProfileStatus.captured
    && workerProfileStatus.startedWallMs <= flightWallMs && workerProfileStatus.stoppedWallMs >= endWallMs;
  const hostEnd = sampleHostResources();
  if (HEAP_SAMPLING) {
    await markHeap('end of flight tail');
    await writeHeapSampling(cdp, heapMarks);
  }
  const traceFile = TRACE ? await stopTraceToFile(cdp, OUT_DIR, traceCategories) : null;

  const atEnd = await page.evaluate(readGpuAndOpeningInPage).catch(() => null);
  const runtimeBinding = await page.evaluate(readLaunchRuntimeBindingInPage).catch(() => null);
  const census = await page.evaluate(canvasCensusInPage).catch(() => []);
  const trace = await collectLaunchObservers(page);
  const timeline = { profileStartWallMs, newGameWallMs, launchWallMs, flightWallMs, endWallMs };
  const baseline = sourceOverlayMetadata();
  const captureMetadata = {
    source: {
      sourceCommit: baseline?.sourceCommit || repositoryCommit,
      repoCommit: repositoryCommit,
      mergedSourceDigest: sourceDigest,
      probeDigest,
      baselineManifest: baseline?.manifest || null,
      baselineSourceCommit: baseline?.sourceCommit || null,
      baselineOverlayDigest: baseline?.sourceOverlayDigest || null,
      servedSourceOverlayIdentity: baseline?.servedIdentity || null,
    },
    runtime: runtimeBinding,
    workerProfile: workerProfileStatus,
    host: summarizeHostResources(hostStart, hostEnd),
    ...(lateShadowEnable ? { lateShadowEnable } : {}),
    ...(warmup ? { launch: {
      mode: 'same-session-warm-second-public-adventure-launch',
      warmup: {
        launchToFlightMs: warmup.launchToFlightMs,
        rendererAtFlight: warmup.contextAtFlight,
      },
      contextBeforeMeasuredLaunch: warmup.context,
      linkLedgerReset,
    } } : {}),
  };

  const measuredProfileNote = warmup
    ? 'same live Electron session; second public Adventure Launch after first reached flight'
    : profileNote;
  writeLaunchReport({ profile, trace, timeline, atFlight, atEnd, census, profileNote: measuredProfileNote, captureMetadata });
  fs.writeFileSync(path.join(OUT_DIR, 'profile.cpuprofile'), JSON.stringify(profile), 'utf8');
  fs.writeFileSync(path.join(OUT_DIR, 'canvas-census.json'), JSON.stringify(census, null, 1), 'utf8');
  fs.writeFileSync(path.join(OUT_DIR, 'launch-trace.json'), JSON.stringify({ timeline, captureMetadata, stages: trace.stages, longTasks: trace.longTasks, atFlight, atEnd }, null, 1), 'utf8');
  if (TRACE) writeTraceSummary(traceFile, clockSync, timeline, trace.stages);
  log(`stages: ${trace.stages.map((stage) => `${stage.id}@${((stage.wallMs - launchWallMs) / 1000).toFixed(1)}s`).join(' ')}`);
  log(`long tasks: ${trace.longTasks.length}; resources observed: ${trace.resources.length}`);
  } finally {
    await stopLaunchWorkerProfile();
    if (WORKER_PROFILE) {
      fs.writeFileSync(path.join(OUT_DIR, 'worker-profile-status.json'), JSON.stringify(workerProfileStatus, null, 2));
      if (workerProfileStatus.error) log(`worker-profile unavailable: ${workerProfileStatus.error}`);
    }
    await disposeFlightFailureObserver(page);
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const { _electron: electron } = await loadPlaywright();
const baseEnv = {
  ...process.env,
  SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: '1',
  // electron/preload.cjs copies this into a private boot key before any game
  // module evaluates; blank clears a prior diagnostic arm.
  SPACEFACE_DOMAIN_PROFILE: requestedDomainProfile || '',
  ...(baselineSourceManifestPath
    ? { SPACEFACE_BASELINE_SOURCE_MANIFEST: baselineSourceManifestPath }
    : {}),
};
const launch = KEEP_PROFILE
  ? createKeptElectronLaunch(KEEP_PROFILE, baseEnv)
  : createIsolatedElectronLaunch({ root: ROOT, taskId: 'main-thread-profile', timeout: 180_000, baseEnv });
if (EXTRA_CHROMIUM_ARGS.length) launch.options.args = [...(launch.options.args || []), ...EXTRA_CHROMIUM_ARGS];
const profileNote = KEEP_PROFILE
  ? `kept evidence profile \`${path.basename(launch.userDataDir)}\` (${launch.existed ? 'reused: warm GPU program and HTTP caches' : 'new: cold start'})`
  : 'fresh temporary evidence profile (cold GPU program cache and HTTP cache)';

let app = null;
let diagnosticPage = null;
let cdpSession = null;
let electronChildProcess = null;
let electronProcessMonitor = null;
const startupIssues = [];
let displayHz = null;
let runtimeClosed = false;
try {
  log(`launching isolated Electron; ${profileNote}`);
  app = await electron.launch(launch.options);
  electronChildProcess = app.process();
  electronProcessMonitor = createElectronProcessMonitor({ electronApp: app, childProcess: electronChildProcess });
  displayHz = await app.evaluate(({ screen, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const display = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
    return Number.isFinite(display.displayFrequency) && display.displayFrequency > 0
      ? display.displayFrequency : null;
  });
  const page = await app.firstWindow({ timeout: 180_000 });
  diagnosticPage = page;
  page.on('pageerror', error => startupIssues.push(String(error?.stack || error).slice(0, 4000)));
  page.on('console', message => {
    if (message.type() === 'error' && startupIssues.length < 40) startupIssues.push(message.text().slice(0, 4000));
  });
  // A cold native source boot can outlast Playwright's default 30-second apparatus timeout.
  // This does not change the measured flight window or the game's loading-time result.
  await page.waitForLoadState('domcontentloaded', { timeout: 180_000 });
  if (BUFFER_RESIZE_DIAG) {
    // Electron creates its first page before Playwright can install init scripts. Reload only
    // for this explicit diagnostic mode so the existing renderer arm is present before startup;
    // the ordinary cold profile stays unarmed and remains the performance measurement.
    const { installBufferResizeDiagnosticInitScript } = await import('./lib/releaseSoakProbe.mjs');
    await installBufferResizeDiagnosticInitScript(page);
    log('buffer-resize diagnostics armed by one setup reload; this run is diagnostic, not a cold baseline');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
  }
  if (baselineSourceOverlay) {
    servedSourceOverlayIdentity = await page.evaluate(async () => {
      const response = await fetch('/__source_overlay_identity', { cache: 'no-store' });
      if (!response.ok) throw new Error(`source overlay identity endpoint returned ${response.status}`);
      return response.json();
    });
    if (servedSourceOverlayIdentity.sourceOverlayDigest !== baselineSourceOverlay.identity.sourceOverlayDigest) {
      throw new Error('served source overlay digest differs from the validated baseline manifest');
    }
  }

  cdpSession = await page.context().newCDPSession(page);
  await cdpSession.send('Profiler.enable');
  // A launch window runs ~60 s; half-millisecond sampling keeps the profile a manageable size.
  await cdpSession.send('Profiler.setSamplingInterval', { interval: EFFECTIVE_SAMPLING_US });

  if (FROM_LAUNCH) await runLaunchProfile(page, cdpSession, profileNote);
  else await runSteadyFlightProfile(page, cdpSession);
  if (!PERF_ARMS.length && fs.existsSync(path.join(OUT_DIR, 'cadence.json'))) {
    const record = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'cadence.json'), 'utf8'));
    record.metadata.sourceDigestAfter = await digestServedSourcePaths();
    record.metadata.sourceStable = record.metadata.sourceDigest === record.metadata.sourceDigestAfter;
    fs.writeFileSync(path.join(OUT_DIR, 'cadence.json'), JSON.stringify(record, null, 1));
    if (!record.metadata.sourceStable) log('source changed during capture; diagnostic only');
  }
  log(`report ${path.join(OUT_DIR, 'report.md')}`);
} catch (error) {
  // A failed startup has no cadence window. Preserve the visible route and its errors so
  // the next investigation can distinguish missing controls from a failed module boot.
  let route = null;
  try {
    route = await diagnosticPage?.evaluate(() => {
      const state = window.SF?.state || null;
      const render = state?.render || window.SF?.registry?.get?.('render')?.state?.render || null;
      const isScalar = (value) => value == null
        || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
      const scalarFields = (value, limit = 24) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const out = {};
        for (const key of Object.keys(value).slice(0, limit)) {
          try {
            if (isScalar(value[key])) out[key] = value[key];
          } catch { /* diagnostics must not invoke a throwing getter twice */ }
        }
        return out;
      };
      const ledger = Array.isArray(render?.loadSession?.census?.cookLedger)
        ? render.loadSession?.census?.cookLedger.slice(-50).map((row) => scalarFields(row, 32))
        : null;
      const requiredPackageAdmission = scalarFields(render?.loadSession?.census?.requiredPackageAdmission, 24);
      const firstPictureState = render?.openingFirstPictureState || render?.openingFirstPicture || null;
      const openingFirstPicture = {
        ready: typeof render?.loadSession?.picture.ready === 'boolean'
          ? render.loadSession?.picture.ready
          : (typeof firstPictureState?.ready === 'boolean' ? firstPictureState.ready : null),
        phase: typeof render?.loadSession?.picture?.phase === 'string'
          ? render.loadSession?.picture?.phase
          : (typeof render?.loadSession?.picture?.phase?.stage === 'string'
            ? render.loadSession?.picture?.phase.stage
            : (typeof firstPictureState?.phase === 'string' ? firstPictureState.phase : null)),
      };
      const capturedPlan = render?.capturedPlan || render?.capturedplan || render?.loadSession?.picture.plan || null;
      let counts = scalarFields(capturedPlan?.counts, 24);
      if (counts == null && capturedPlan && typeof capturedPlan === 'object') {
        counts = {};
        for (const [key, value] of [
          ['roots', capturedPlan.roots],
          ['drawLeaves', capturedPlan.drawLeaves],
          ['geometryBuffers', capturedPlan.geometryBuffers],
          ['materials', capturedPlan.materials],
          ['textures', capturedPlan.textures],
          ['programCompileSubjects', capturedPlan.programCompileSubjects],
          ['compileSubjects', capturedPlan.compileSubjects],
        ]) {
          if (Array.isArray(value)) counts[key] = value.length;
        }
      }
      const blockingReasons = Array.isArray(capturedPlan?.blockingReasons)
        ? capturedPlan.blockingReasons.slice(0, 50).map((reason) => scalarFields(reason, 16))
        : null;
      let pendingPipelineAdmissions = null;
      try {
        const pending = typeof render?.pendingPipelineAdmissions === 'function'
          ? render.pendingPipelineAdmissions() : render?.pendingPipelineAdmissions;
        pendingPipelineAdmissions = Number.isFinite(Number(pending)) ? Number(pending) : null;
      } catch { /* diagnostics must not change the failure route */ }
      return {
        url: location.href,
        text: document.body?.innerText?.slice(0, 12000),
        buttons: [...document.querySelectorAll('button')].map(button => button.textContent),
        mode: state?.mode,
        render: {
          openingCookLedger: ledger,
          requiredPackageAdmission,
          openingFirstPicture,
          capturedPlan: {
            complete: typeof capturedPlan?.complete === 'boolean' ? capturedPlan.complete : null,
            blockingReasons,
            counts,
            roots: Array.isArray(capturedPlan?.roots)
              ? capturedPlan.roots.slice(0, 50).map(root => ({
                ...scalarFields(root, 48),
                productionBoundary: scalarFields(root?.productionBoundary, 32),
              })) : null,
          },
          pendingPipelineAdmissions,
          bufferResizeDiagnosticLastFailure: render?.bufferResizeDiagnostic?.lastFailure || null,
        },
      };
    });
  } catch (_) { /* the failed runtime may have closed its page */ }
  let flightFailure = error?.flightFailure || null;
  if (!flightFailure) {
    try {
      const rawFlightFailure = await diagnosticPage?.evaluate(() =>
        window.__SF_PROFILE_FLIGHT_FAILURE_WATCH__?.read?.() || null);
      flightFailure = rawFlightFailure ? normalizeFlightStartFailure(rawFlightFailure) : null;
    } catch (_) { /* the failed runtime may have closed its page */ }
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'failure.json'), JSON.stringify({
    error: String(error?.stack || error), startupIssues, route, flightFailure,
  }, null, 2));
  throw error;
} finally {
  const cleanup = {
    startedAt: new Date().toISOString(),
    cdpDetached: false,
    appCloseSettled: false,
    appCloseError: null,
    gracefulProcessClose: null,
    forcedClose: null,
    runtimeClosed: false,
    profileRemoved: false,
    disposition: 'unconfirmed',
  };
  if (cdpSession) {
    const detached = await boundedProbeOperation('CDP session detach', 2_000, () => cdpSession.detach());
    cleanup.cdpDetached = detached.settled && !detached.error;
    if (!cleanup.cdpDetached) cleanup.cdpDetachError = detached.error || 'CDP detach did not settle';
    cdpSession = null;
  }

  if (app) {
    electronProcessMonitor?.markClosing();
    const closeResult = await boundedProbeOperation('Electron application close', 5_000, () => app.close());
    cleanup.appCloseSettled = closeResult.settled && !closeResult.error;
    cleanup.appCloseError = closeResult.error || null;

    try {
      cleanup.gracefulProcessClose = await waitForElectronProcessClose(
        electronChildProcess, 5_000, electronProcessMonitor,
      );
    } catch (error) {
      cleanup.gracefulProcessClose = { closed: false, error: String(error?.message || error) };
    }
    runtimeClosed = cleanup.gracefulProcessClose?.closed === true;

    if (!runtimeClosed && !KEEP_PROFILE) {
      const snapshot = electronProcessMonitor?.snapshot?.() || {};
      const capturedPid = Number(snapshot.pid);
      const childPid = Number(electronChildProcess?.pid);
      const exactLiveChild = !!electronChildProcess
        && electronProcessMonitor?.childProcess === electronChildProcess
        && Number.isSafeInteger(childPid) && childPid > 0 && capturedPid === childPid
        && electronChildProcess.exitCode == null && electronChildProcess.signalCode == null
        && snapshot.processExitEvents?.length === 0;
      if (exactLiveChild) {
        try {
          cleanup.forcedClose = await forceCloseOwnedElectronTree({ pid: childPid, platform: process.platform });
          if (cleanup.forcedClose?.pass === true) {
            const closed = await waitForElectronProcessClose(electronChildProcess, 5_000, electronProcessMonitor);
            cleanup.forcedClose.close = closed;
            runtimeClosed = closed?.closed === true;
          }
        } catch (error) {
          cleanup.forcedClose = { pass: false, error: String(error?.message || error) };
        }
      } else {
        cleanup.forcedClose = { attempted: false, reason: 'exact live Electron child ownership was not provable' };
      }
    } else if (!runtimeClosed) {
      cleanup.forcedClose = { attempted: false, reason: 'kept evidence profile does not permit forced runtime cleanup' };
    }
  } else {
    runtimeClosed = true;
  }

  cleanup.runtimeClosed = runtimeClosed;
  cleanup.disposition = runtimeClosed
    ? (cleanup.forcedClose?.pass === true ? 'forced-owned-runtime-close' : 'graceful-runtime-close')
    : 'runtime-close-unconfirmed';
  if (runtimeClosed) {
    try {
      launch.cleanup({ runtimeClosed: true });
      cleanup.profileRemoved = !KEEP_PROFILE;
    } catch (error) {
      cleanup.profileCleanupError = String(error?.message || error);
      console.warn('[main-thread-profile] isolated profile cleanup failed:', cleanup.profileCleanupError);
    }
  } else {
    cleanup.profileRetained = !KEEP_PROFILE;
    console.warn('[main-thread-profile] runtime shutdown was not confirmed; retaining isolated profile');
  }
  cleanup.finishedAt = new Date().toISOString();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'cleanup.json'), JSON.stringify(cleanup, null, 1), 'utf8');
  log(`cleanup ${cleanup.disposition}`);
  electronProcessMonitor?.stop?.();
}

for (const analyze of deferredTraceAnalyses) analyze();
