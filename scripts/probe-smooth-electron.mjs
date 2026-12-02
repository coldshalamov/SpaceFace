// SMOOTHNESS probe (referee, 2026-11-22). Plays the DESKTOP build the way the owner does and
// measures draw submission intervals and simulation timing.
//
// The ordinary probe uses the player's bundled sim worker and saved Video profile. The
// 720p default uses a 1280x720 physical client. 1080p and Native use 1920x1080.
//
// The run is asserted before any number is printed: wrong window size, loose worker modules, a
// different GPU tier or a route that is not the fight it claims exits non-zero with no numbers.
//
// What is recorded, from before the run is launched (so run starts and post-pause moments count):
//   - each observed world submission (state.render.worldSubmittedFrames moving), tagged live / transition /
//     menu. "Live" = flight, time scale > 0, not docked, no reveal veil. A "transition" is the first
//     3 s after the world becomes live (run start, level-up pick, shop, pause) and any frame that
//     straddles the change;
//   - every Long Animation Frame (>= 50 ms) with its scripts, every long task, every hole in a
//     20 Hz in-page timer;
//   - main-thread busy time (CDP Performance.getMetrics), the game callback's own duration;
//   - world speed (simulation seconds per wall second), worker step times, the freeze criteria.
// The judged window alternates 10 s segments "as he has it" (the game's own frame cap) and "cap
// lifted" (--cap, default 60) in ONE run, so the two are measured under the same load.
// GPU timer queries normally run after the judged window. --gpu-pass-diagnostic instead
// captures the first active frames and excludes the run from performance acceptance.
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/probe-smooth-electron.mjs \
//     --route=swarm|adventure [--round=6] [--arena=helios_core] [--hull=ship_hornet] \
//     [--sector=sector_helios_prime] [--seed=4242] [--seconds=60] [--cap=60] [--trace] [--profile] --out=<dir>
// --reference: foreground native-scale High quality at 60, isolated settings, pinned Foundry
// seed and input schedule. --trace=display captures compositor events for separate inspection.
// --reference-resolution=720: foreground 1280x720 Balanced audit at 60; omit for the Native audit.
// --display-witness=<exe>: Windows DXGI frame and pose witness for the foreground reference run.
// --reference-tape=<json>: schedule the exact same authority inputs on each reference run.
// --accepted-picture-camera: sample selected-picture age and drawn camera on that tape's accepted world submits.
// --reference-worker=<js>: capture the isolated launch's worker bundle once and reuse exact bytes.
// --gpu-frame-limit=1|2: compare bounded unfinished WebGL world submissions with a pinned tape and worker.
// --depth-normals-replay: after measurement, compare normal sources on one paused Foundry frame.
//
// --profile: a sampling CPU profile of the main thread across the judged window, counted only while
// the world is live, written as <out>/profile.txt (+ profile.json, main.cpuprofile): self, by-file,
// inclusive and entry-point tables in ms per submission, for all frames and split by expected refresh
// refreshes taken (scripts/lib/smoothProfile.mjs). The sampler costs a few percent, so a profiled
// run is for finding owners, not for the scoreboard.
//
// --scheduling=both|focused|unfocused (default both). The referee's window never takes focus, so
// Windows schedules it as a background window; a player's game is focused, and the shell then gives
// it above-normal priority and no power throttling (scripts/lib/playerPresence.cjs). The judged rows
// are measured with that same scheduling applied to the test game's processes
// (scripts/lib/processScheduling.cjs). "both" adds a 15 s as-he-has-it stretch scheduled as the
// unfocused window it really is, printed beside them; "unfocused" judges the whole run that way
// (the referee before 2026-11-22).
// --census: after the judged window, a few seconds with the renderer wrapped: WebGL calls by name,
// every draw with its owner, material, program and geometry, and the scene-graph size, per submitted
// frame (<out>/census.txt; scripts/lib/smoothCensus.mjs).
// --eval-file=<path>: JavaScript run in the page before the route starts, for an on/off experiment
// in the referee's own setup (a live switch, a style rule). The run is marked as an experiment.
//
// --ab=<switch>[,<switch>...][;<group>...]: an in-run on/off measurement of render frame-cost switches
// (src/render/frameCostSwitches.js, flipped live through globalThis.__sfRfx). The judged segments
// alternate switch OFF / switch ON instead of his cap / cap lifted, both sides at the lifted cap, so
// machine load (which swings 2-3x a minute here) lands on both sides alike. The "asis" mode of the
// report is then the OFF side and "lift" the ON side (report.ab says so); <out>/ab.txt has the
// table, per-pair ratios and each side's dynamic-resolution scale.
//
// Writes <out>/report.json (+ frames.json, loaf.json, samples.json). npm run check:smooth judges.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBoundedDiagnosticTrace } from './lib/boundedDiagnosticTrace.mjs';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { observeSmoothPicture } from './lib/smoothPictureWitness.mjs';
import { smoothProbeNative720Mismatch, smoothProbeRaster, smoothProbeRasterMatches } from './lib/smoothProbeRaster.mjs';

requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-smooth-electron.mjs');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const ROUTE = String(argv.route || 'swarm');
const REFERENCE = argv.reference === true;
const referenceResolutionArg = argv['reference-resolution'];
if (referenceResolutionArg !== undefined && (!REFERENCE || !['720', 'native'].includes(referenceResolutionArg))) {
  throw new Error('--reference-resolution requires --reference and accepts 720 or native');
}
const REFERENCE_RESOLUTION = referenceResolutionArg === '720' ? 720 : 'native';
const NATIVE_720_REFERENCE = REFERENCE && REFERENCE_RESOLUTION === 720;
const REFERENCE_PRESET = REFERENCE_RESOLUTION === 720 ? 'medium' : 'high';
const ROUND = Number(argv.round || 6);
const ARENA = argv.arena ? String(argv.arena) : '';
const HULL = argv.hull ? String(argv.hull) : '';
const SECTOR = String(argv.sector || 'sector_helios_prime');
const SEED = Number(argv.seed ?? (REFERENCE && ROUTE === 'swarm' ? 73311 : 4242));
if (REFERENCE && (!Number.isSafeInteger(SEED) || SEED < 1 || SEED > 0xffffffff)) {
  throw new RangeError('--reference requires a positive 32-bit seed');
}
const SECONDS = Number(argv.seconds ?? 60);
if (!Number.isFinite(SECONDS) || SECONDS <= 0 || SECONDS > 900) {
  throw new RangeError('--seconds must be greater than zero and at most 900');
}
const REFERENCE_TAPE_PATH = typeof argv['reference-tape'] === 'string'
  ? resolve(ROOT, argv['reference-tape']) : null;
const REFERENCE_WORKER_PATH = typeof argv['reference-worker'] === 'string'
  ? resolve(ROOT, argv['reference-worker']) : null;
if (argv['reference-worker'] && !(REFERENCE_WORKER_PATH && REFERENCE_TAPE_PATH)) {
  throw new Error('--reference-worker requires a bundle file path and --reference-tape');
}
let referenceTape = null;
let referenceTapeSha256 = null;
if (REFERENCE_TAPE_PATH) {
  if (!REFERENCE || ROUTE !== 'swarm' || statSync(REFERENCE_TAPE_PATH).size > 256 * 1024) {
    throw new Error('--reference-tape requires a bounded tape file and the reference Swarm route');
  }
  referenceTape = JSON.parse(readFileSync(REFERENCE_TAPE_PATH, 'utf8'));
  if (referenceTape?.schema !== 'spaceface.reference-input-tape.v1'
      || referenceTape.arenaId !== 'helios_core' || referenceTape.seed !== SEED || referenceTape.wave !== ROUND
      || !Array.isArray(referenceTape.commands) || !referenceTape.commands.length) {
    throw new Error('Reference tape must match the requested Foundry seed and round');
  }
  referenceTapeSha256 = createHash('sha256').update(JSON.stringify(referenceTape)).digest('hex');
}
const ACCEPTED_PICTURE_CAMERA = argv['accepted-picture-camera'] === true;
if (argv['accepted-picture-camera'] !== undefined && (!ACCEPTED_PICTURE_CAMERA || !referenceTape)) {
  throw new Error('--accepted-picture-camera requires --reference-tape');
}
const LIFT_CAP = REFERENCE ? 0 : Number(argv.cap ?? 60);
const SEGMENT_S = Number(argv.segment || (typeof argv.ab === 'string' ? 4 : 10));
const TRACE = argv.trace === true || typeof argv.trace === 'string';
// --trace=deep also records the compositor's own events and which DOM nodes had their style,
// layout or paint invalidated and why (heavy: use short runs).
const TRACE_DEEP = argv.trace === 'deep';
const TRACE_DISPLAY = argv.trace === 'display';
const ACTIVE_AUTHORED_CHUNKS = argv['active-authored-chunks'] === true;
const DISPLAY_WITNESS = typeof argv['display-witness'] === 'string' ? resolve(ROOT, argv['display-witness']) : '';
if (argv['display-witness'] && (!DISPLAY_WITNESS || !REFERENCE || process.platform !== 'win32')) {
  throw new Error('--display-witness requires a Windows recorder path and --reference');
}
const GPU_FRAME_LIMIT = argv['gpu-frame-limit'] === undefined ? 0 : Number(argv['gpu-frame-limit']);
if (argv['gpu-frame-limit'] !== undefined && (!(GPU_FRAME_LIMIT === 1 || GPU_FRAME_LIMIT === 2)
    || !DISPLAY_WITNESS || !REFERENCE_WORKER_PATH)) {
  throw new Error('--gpu-frame-limit requires 1 or 2, a display recorder, and a pinned reference worker');
}
const PROFILE = argv.profile === true || (typeof argv.profile === 'string' && argv.profile !== '0');
const PROFILE_INTERVAL_US = Math.max(100, Number(argv['profile-interval'] || 500));
const CENSUS = argv.census === true;
const ACTIVE_CENSUS = argv.census === 'active';
const GPU_PASS_DIAGNOSTIC = argv['gpu-pass-diagnostic'] === true;
const POINT_GUARD_REPLAY = argv['deck-point-guard-replay'] === true;
const ACTIVE_CHUNKS_REPLAY = argv['active-chunks-replay'] === true;
const DEPTH_NORMAL_REPLAY = argv['depth-normals-replay'] === true;
const DECK_REPLAY = argv['deck-order-replay'] === true || POINT_GUARD_REPLAY || ACTIVE_CHUNKS_REPLAY;
if (DECK_REPLAY && (!REFERENCE || ROUTE !== 'swarm' || CENSUS || ACTIVE_CENSUS || GPU_PASS_DIAGNOSTIC)) {
  throw new Error('Frozen picture comparisons require an otherwise uninstrumented reference Swarm route');
}
if (ACTIVE_CENSUS && (!REFERENCE || ROUTE !== 'swarm')) {
  throw new Error('--census=active requires the reference Swarm route');
}
if (DEPTH_NORMAL_REPLAY && (!REFERENCE || ROUTE !== 'swarm' || DECK_REPLAY || CENSUS || ACTIVE_CENSUS || GPU_PASS_DIAGNOSTIC)) {
  throw new Error('Depth-normal replay requires the reference Swarm route without other draw diagnostics');
}
const SCHEDULING = REFERENCE ? 'focused'
  : ['both', 'focused', 'unfocused'].includes(argv.scheduling) ? argv.scheduling : 'both';
const UNFOCUSED_STRETCH_S = 15;
const EVAL_FILE = typeof argv['eval-file'] === 'string' ? resolve(ROOT, argv['eval-file']) : '';
// Groups separated by ';' are measured one after another in the same boot (the judged time is split
// between them); names inside a group (comma list) flip together.
const AB = typeof argv.ab === 'string'
  ? argv.ab.split(';').map((g) => g.split(',').map((x) => x.trim()).filter(Boolean)).filter((g) => g.length) : null;
if (REFERENCE && (AB || EVAL_FILE || argv.hand || ARENA || HULL)) {
  throw new Error('--reference uses the default Foundry arena, starter fit and fixed input. Use --seed for a held-out fixture.');
}
// Settle before each judged segment: long enough for a flipped switch's first frames (and dynamic
// resolution's reaction) to fall outside the judged window.
// --hand=turret: no held thrust (fire held, turning in place) so the fight comes to the ship. A
// round-6 pilot holding W meets the Foundry rim and the run ends in ~20 s; an on/off measurement
// needs minutes of the same fight.
const TURRET = REFERENCE && ROUTE === 'swarm' || argv.hand === 'turret';
const SETTLE_MS = AB ? Number(argv['ab-settle'] || 1200) : 300;
const TRANSITION_S = 3;
const OUT = resolve(ROOT, String(argv.out || `.devshots/smooth/adhoc-${ROUTE}`));
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { assertIsolatedElectronRootUrl, createIsolatedElectronLaunch } = await import('./lib/electronTestIsolation.mjs');
const { closeOwnedElectronRuntime, createElectronCanonicalUrlTracker,
  createElectronProcessMonitor } = await import('./lib/alphaLiveBaselineElectronContracts.mjs');
const { loadPlaywright } = await import('./lib/load-playwright.mjs');
const { installCspSafePlaywrightPolling, withPlaywrightDeadline } = await import('./lib/playwrightCspPolling.mjs');
const { installFirstLightPromptHandler } = await import('./player-truth/routes.mjs');
const { createHand, PRESS_THROUGH_SCREENS } = await import('./lib/playHand.mjs');
const { summarizeSmoothProfile, formatSmoothProfile, summarizeSmoothTrace, formatSmoothTrace, summarizeSmoothInvalidations, formatSmoothInvalidations, SMOOTH_PROFILE_SYNC_FN } = await import('./lib/smoothProfile.mjs');
const { installSmoothCensus, collectSmoothCensus, formatSmoothCensus } = await import('./lib/smoothCensus.mjs');
const processScheduling = createRequire(import.meta.url)('./lib/processScheduling.cjs');
const { _electron: electron } = await loadPlaywright({ disposableScratch: true });

// His video settings, read-only. Only the settings profile is copied; saves are never touched.
function readOwnerSettings() {
  try {
    const { resolvePlayerSaveDir } = createRequire(import.meta.url)('./lib/playerSaveStore.cjs');
    const file = join(resolvePlayerSaveDir(process.env), 'sf.settings.profile.v1.json');
    const text = readFileSync(file, 'utf8');
    const parsed = JSON.parse(text);
    return { text, video: (parsed.settings && parsed.settings.video) || null };
  } catch (_) { return null; }
}
const ownerSettings = REFERENCE ? null : readOwnerSettings();
const WANT = smoothProbeRaster(REFERENCE ? REFERENCE_RESOLUTION : ownerSettings?.video?.resolution);

let referenceWorker = null;
if (REFERENCE_WORKER_PATH) {
  const byteLimit = 96 * 1024 * 1024;
  const reused = existsSync(REFERENCE_WORKER_PATH);
  let bytes;
  let sourceBuildDigest = null;
  if (reused) {
    if (statSync(REFERENCE_WORKER_PATH).size > byteLimit) throw new RangeError('Reference worker bundle exceeds the byte limit');
    bytes = readFileSync(REFERENCE_WORKER_PATH);
  } else {
    const { createDevSimWorkerBundleProvider } = await import('./lib/devSimWorkerBundle.mjs');
    const bundle = await createDevSimWorkerBundleProvider({ root: ROOT }).getBundle();
    bytes = bundle.bytes;
    sourceBuildDigest = bundle.digest;
  }
  if (!(bytes.length > 0 && bytes.length <= byteLimit)) throw new RangeError('Invalid reference worker bundle size');
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (!reused) {
    mkdirSync(dirname(REFERENCE_WORKER_PATH), { recursive: true });
    writeFileSync(REFERENCE_WORKER_PATH, bytes, { flag: 'wx' });
  }
  referenceWorker = { digest, sourceBuildDigest, bytes: bytes.length, reused };
}

const launch = createIsolatedElectronLaunch({ root: ROOT, taskId: `smooth-${ROUTE}`, timeout: 180000, baseEnv: {
  ...process.env,
  ...(REFERENCE ? { SPACEFACE_TEST_VISIBLE: '1', SPACEFACE_EVIDENCE_HIDE_WINDOW: '0' } : {}),
  SPACEFACE_EVIDENCE_SHOW_INACTIVE: REFERENCE ? '0' : '1',
  SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: REFERENCE ? '0' : '1',
  SPACEFACE_EVIDENCE_PLAYER_WORKER_BUNDLE: '1',
  SPACEFACE_EVIDENCE_PINNED_WORKER_BUNDLE: REFERENCE_WORKER_PATH ?? '',
  SPACEFACE_EVIDENCE_CONTENT_SIZE: `${WANT.w}x${WANT.h}`,
} });

const report = { schema: 'spaceface.smooth.v1', route: ROUTE, round: ROUTE === 'swarm' ? ROUND : null,
  arena: ARENA || null, hull: HULL || null, sector: ROUTE === 'adventure' ? SECTOR : null,
  seconds: SECONDS, liftCap: LIFT_CAP, reference: REFERENCE,
  rasterTarget: WANT,
  frameEvidence: 'world draw submissions sampled by requestAnimationFrame',
  errors: [], notes: [] };
if (referenceWorker) report.referenceWorker = referenceWorker;
if (GPU_PASS_DIAGNOSTIC || ACTIVE_CENSUS || DECK_REPLAY || DEPTH_NORMAL_REPLAY) {
  report.diagnostic = DEPTH_NORMAL_REPLAY ? 'frozen-depth-normals' : ACTIVE_CHUNKS_REPLAY ? 'frozen-active-authored-chunks'
    : POINT_GUARD_REPLAY ? 'frozen-deck-point-guard' : DECK_REPLAY ? 'frozen-deck-order'
    : ACTIVE_CENSUS ? 'active-draw-census' : 'gpu-pass-diagnostic';
  report.acceptanceEligible = false;
}
let app = null;
let displayWitness = null;
let pictureWitnessPending = false;
let ownedRuntime = null;
const fail = (why) => { const e = new Error(why); e.smoothAssert = true; throw e; };
const pct = (values, p) => {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  return a.length ? +a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))].toFixed(1) : null;
};
function cpuTimes() {
  let idle = 0; let total = 0;
  for (const c of os.cpus()) { for (const v of Object.values(c.times)) total += v; idle += c.times.idle; }
  return { idle, total };
}

try {
  app = await electron.launch(launch.options);
  ownedRuntime = { electronApp: app };
  ownedRuntime.childProcess = app.process();
  ownedRuntime.processMonitor = createElectronProcessMonitor(ownedRuntime);
  const page = await app.firstWindow({ timeout: 180000 });
  ownedRuntime.page = page;
  const canonicalUrlTracker = createElectronCanonicalUrlTracker(page, { bootstrapTimeoutMs: 90_000, allowAnyLoopbackPort: true });
  ownedRuntime.canonicalUrlTracker = canonicalUrlTracker;
  ownedRuntime.rootUrl = assertIsolatedElectronRootUrl(await canonicalUrlTracker.waitForCanonicalRoot(90_000));
  installCspSafePlaywrightPolling(page);
  await installFirstLightPromptHandler(page, () => {});
  page.on('pageerror', (e) => { if (report.errors.length < 30) report.errors.push(String(e.message || e).slice(0, 300)); });
  await page.waitForLoadState('domcontentloaded', { timeout: 180000 });
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: 240000 });
  await page.evaluate(async ({ settingsText, reference, preset, resolution }) => {
    if (reference) {
      const { applyQualityPreset } = await import('/src/render/adaptiveQuality.js');
      const settings = { video: { ...window.SF.state.settings.video }, gameplay: { gameSpeed: 1 } };
      applyQualityPreset(settings, preset);
      Object.assign(settings.video, { resolution, frameCap: 60, vsync: true });
      localStorage.setItem('sf.settings.profile.v1', JSON.stringify({ version: 1, settings }));
    }
    try {
      sessionStorage.setItem('sf.cinematicSeen', '1');
      if (settingsText) localStorage.setItem('sf.settings.profile.v1', settingsText);
    } catch { /* storage gated */ }
  }, { settingsText: ownerSettings?.text ?? null, reference: REFERENCE, preset: REFERENCE_PRESET, resolution: WANT.resolution });
  if (referenceTape) {
    // Attach the tape to the one production worker initialization. The shipped scenario
    // document keeps its normal schema, validation and content identity.
    await page.addInitScript((tape) => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...options) {
        if (message?.kind === 'init' && message.profile === 'production' && message.clockMode === 'worker-local') {
          Worker.prototype.postMessage = post;
          message = { ...message, referenceInputTape: tape };
          globalThis.__smReferenceTapeSent = true;
        }
        return Reflect.apply(post, this, [message, ...options]);
      };
    }, referenceTape);
    report.referenceTape = { sha256: referenceTapeSha256, commands: referenceTape.commands.length,
      lastRelativeTick: referenceTape.commands.at(-1).tick, physicalInput: false };
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window.SF?.state && window.SF?.bus)
    || document.querySelector('.sf-state[data-failure-message]'), null, { timeout: 240000 });
  const bootFailure = await page.evaluate(() => document.querySelector('.sf-state[data-failure-message]')?.dataset.failureMessage);
  if (bootFailure) fail(`The game reported a boot failure (${bootFailure})`);
  await page.waitForFunction(() => typeof window.SF.simLaneDiag === 'function'
    || (window.SF.ctx?.simLane === 'main' && document.getElementById('boot-overlay')?.style.display === 'none'),
  null, { timeout: 240000 });
  if (!await page.evaluate(() => typeof window.SF.simLaneDiag === 'function')) fail('The native launch fell back to the local simulation');
  if (referenceTape && !await page.evaluate(() => globalThis.__smReferenceTapeSent === true)) {
    fail('The production worker did not receive the input tape');
  }
  if (ACTIVE_AUTHORED_CHUNKS) {
    await page.evaluate(() => { (globalThis.__sfRfx ||= {}).activeAuthoredChunks = true; });
    report.activeAuthoredChunks = true;
  }
  const readVideo = () => page.evaluate(() => {
    const v = window.SF.state.settings?.video || {};
    return { qualityMode: v.qualityMode, qualityPreset: v.qualityPreset, resolution: v.resolution,
      frameCap: v.frameCap, bloom: v.bloom, shadows: v.shadows, vsync: v.vsync };
  });
  const bootVideo = await readVideo();
  const cdp = await page.context().newCDPSession(page);
  // The ordinary probe keeps its inactive window. The reference route uses actual focus.
  if (REFERENCE) {
    await app.evaluate(({ BrowserWindow }, fullScreen) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.show();
      if (fullScreen) window.setFullScreen(true);
      window.focus();
    }, Boolean(DISPLAY_WITNESS) && REFERENCE_RESOLUTION === 'native');
    await page.waitForFunction(() => document.hasFocus() && document.visibilityState === 'visible', null, { timeout: 15000 });
  } else await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await cdp.send('Performance.enable').catch(() => {});
  if (EVAL_FILE) {
    // An experiment: run the file's JavaScript in the page (through the debugger, so the page's
    // script policy does not apply). The report says so; it is never a scoreboard row.
    const res = await cdp.send('Runtime.evaluate', { expression: readFileSync(EVAL_FILE, 'utf8'), returnByValue: true, awaitPromise: true }).catch((e) => ({ exceptionDetails: { text: String(e) } }));
    if (res.exceptionDetails) fail(`--eval-file threw: ${JSON.stringify(res.exceptionDetails).slice(0, 300)}`);
    report.experiment = { file: EVAL_FILE.replace(ROOT, '').replace(/\\/g, '/'), returned: res.result ? res.result.value ?? null : null };
    report.notes.push(`EXPERIMENT: ${report.experiment.file} was run in the page before the route started`);
    console.log('experiment', JSON.stringify(report.experiment));
  }

  // DXGI requires a matching native client. CDP can change CSS metrics for the
  // screenshot-only probe without resizing that physical client.
  const readRealm = () => page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: globalThis.devicePixelRatio || 1,
    coi: globalThis.crossOriginIsolated === true }));
  let realm = await readRealm();
  let sizedBy = 'window (frameless, content size)';
  const sizeOk = (r) => r.w === WANT.w && r.h === WANT.h && Math.abs(r.dpr - WANT.dpr) < 0.01;
  const requiresNativeClient = Boolean(DISPLAY_WITNESS) || NATIVE_720_REFERENCE;
  if (requiresNativeClient && !sizeOk(realm)) {
    // Electron applies a native fullscreen/client resize asynchronously.
    await page.waitForFunction(({ w, h, dpr }) => innerWidth === w && innerHeight === h
      && Math.abs(devicePixelRatio - dpr) < 0.01, WANT, { timeout: 5000 }).catch(() => {});
    realm = await readRealm();
  }
  // Windows can give a frameless window a slightly different Chromium client size
  // from the DIP size requested at construction. Correct the actual native window.
  if (NATIVE_720_REFERENCE && Math.abs(realm.dpr - WANT.dpr) < 0.01) {
    for (let attempt = 0; attempt < 2 && !sizeOk(realm); attempt++) {
      await app.evaluate(({ BrowserWindow }, { dw, dh }) => {
        const window = BrowserWindow.getAllWindows()[0];
        const [width, height] = window.getContentSize();
        window.setContentSize(width + dw, height + dh);
      }, { dw: WANT.w - realm.w, dh: WANT.h - realm.h });
      await page.waitForFunction(({ w, h }) => innerWidth === w && innerHeight === h,
        WANT, { timeout: 1000 }).catch(() => {});
      realm = await readRealm();
    }
  }
  if (!sizeOk(realm)) {
    if (requiresNativeClient) {
      const client = DISPLAY_WITNESS ? 'DXGI' : 'Native reference';
      fail(`${client} client is ${realm.w}x${realm.h}@${realm.dpr}, wanted ${WANT.w}x${WANT.h}@${WANT.dpr}`);
    }
    report.notes.push(`window opened at ${realm.w}x${realm.h}@${realm.dpr}; drawing size forced through device-metrics override`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WANT.w, height: WANT.h, deviceScaleFactor: WANT.dpr, mobile: false });
    await sleep(800);
    realm = await readRealm();
    sizedBy = 'device-metrics override';
  }
  if (!sizeOk(realm)) fail(`could not get his screen size: ${realm.w}x${realm.h}@${realm.dpr}, wanted ${WANT.w}x${WANT.h}@${WANT.dpr}`);
  report.realm = { ...realm, sizedBy };
  report.realm.workerBundleDigest = await page.evaluate(async () => {
    try {
      const res = await fetch('/src/core/wholeSimBrowserWorker.js', { method: 'HEAD', cache: 'no-store' });
      return res.headers.get('X-SpaceFace-Dev-Sim-Worker-Digest') || null;
    } catch (_) { return null; }
  }).catch(() => null);
  if (!report.realm.workerBundleDigest) fail('this launch is not running the player\'s bundled sim worker (no bundle digest)');
  if (referenceWorker && report.realm.workerBundleDigest !== referenceWorker.digest) fail('The server worker differs from the saved bundle');
  console.log('realm', JSON.stringify(report.realm));

  // ---- recorder: installed BEFORE the run is launched ----
  await page.evaluate((gpuDiagnosticMs) => {
    const N = 90000;
    const R = { n: 0, t: new Float64Array(N), tn: new Float64Array(N), scr: new Uint8Array(N), pres: new Uint32Array(N), flags: new Uint8Array(N), cb: new Float32Array(N),
      rnd: new Float32Array(N), ui: new Float32Array(N), sim: new Float64Array(N), poseClockFrames: 0,
      seg: 0, callsMax: 0, loaf: [], tasks: [], samples: [], on: true, sample: {}, loafOk: null };
    window.__sm = R;
    const S = window.SF.state;
    const renderOwner = window.SF.registry?.get('render');
    const live = () => S.mode === 'flight' && S.timeScale > 0 && !(S.ui && S.ui.docked === true)
      && !(S.render && S.render.flightVeilHoldsSim === true);
    const gpuBoundary = () => ({
      pageMs: performance.now(), tick: S.tick, simTime: S.simTime,
      worldSubmittedFrames: S.render.worldSubmittedFrames ?? null,
      mode: S.mode, phase: S.run?.phase ?? null, wave: S.run?.wave ?? null,
    });
    R.startGpuCapture = () => {
      const g = S.render.gpuTimers;
      if (!g?.setEnabled) return null;
      if (renderOwner) {
        renderOwner._lastTimedPostRoute = null;
        renderOwner._lastGpuTimingPolicy = null;
      }
      const enabledBefore = g.enabled;
      g.reset();
      if (!g.setEnabled(true)) return null;
      const start = gpuBoundary();
      let routeEvidence;
      const sampleRoute = () => {
        if (renderOwner?._lastTimedPostRoute || !routeEvidence) {
          routeEvidence = {
            activePath: renderOwner?._lastRenderPath ?? null,
            timedPath: renderOwner?._lastTimedPostRoute ?? null,
            timerPolicy: renderOwner?._lastGpuTimingPolicy ?? null,
            graphAvailable: !!renderOwner?._renderGraph,
            configuredDynamicResolution: S.settings?.video?.dynamicResolution ?? null,
            dynamicResolutionEnabled: S.render.dynResEnabled ?? null,
            dynamicResolutionEligible: S.render.dynResEligible ?? null,
            gpuGovernorArmed: renderOwner?._gpuDrsArmed ?? null,
          };
        }
      };
      const snapshot = (end, reason, drain) => {
        sampleRoute();
        const rep = g.getReport();
        const passes = {};
        for (const [key, value] of Object.entries(rep.passes || {})) {
          if (value.samples > 0) passes[key] = { avg: +value.avg.toFixed(2), max: +value.max.toFixed(2), samples: value.samples };
        }
        return { status: rep.status, captureValid: rep.captureValid, routeEvidence,
          queryCounts: rep.queryCounts, passes, start, end, reason, drain };
      };
      const reset = g.reset;
      let finishing;
      let interrupted;
      const finish = (reason) => {
        if (finishing) return finishing;
        const end = gpuBoundary();
        finishing = (async () => {
          const drain = await g.drainPending({ maxPolls: 60, timeoutMs: 250 });
          if (gpuDiagnosticMs) g.reset = reset;
          const result = interrupted ?? snapshot(end, reason, drain);
          g.setEnabled(enabledBefore);
          return result;
        })();
        return finishing;
      };
      if (gpuDiagnosticMs) {
        g.reset = (...args) => {
          // Teardown may reset synchronously between callbacks. Take the final
          // available sample before it destroys queries, and mark any loss.
          interrupted ??= snapshot(gpuBoundary(), 'timer-reset', null);
          void finish('timer-reset');
          return reset(...args);
        };
      }
      return { start, sampleRoute, finish };
    };
    let activeGpu;
    const loop = (now) => {
      if (!R.on) return;
      const combatReady = S.run?.kind !== 'survival' || (S.run.phase === 'active' && S.tick >= 150);
      if (gpuDiagnosticMs && R.gpuDiagnosticArmed && combatReady && live() && Number.isFinite(S.render?.firstPlayableFrameAt)) {
        R.gpuDiagnosticArmed = false;
        const capture = R.startGpuCapture();
        activeGpu = capture;
        R.finishGpuDiagnostic = () => capture?.finish('probe-end') ?? { status: 'unavailable' };
      }
      if (activeGpu) {
        activeGpu.sampleRoute();
        const boundary = gpuBoundary();
        const phaseChanged = boundary.phase !== activeGpu.start.phase || boundary.wave !== activeGpu.start.wave;
        if (!live() || phaseChanged || boundary.pageMs - activeGpu.start.pageMs >= gpuDiagnosticMs) {
          void activeGpu.finish(!live() || phaseChanged ? 'active-phase-ended' : 'diagnostic-window-ended');
          activeGpu = null;
        }
      }
      if (R.referenceArmed && live() && Number.isFinite(S.render?.firstPlayableFrameAt)) {
        R.referenceArmed = false;
        R.seg = 1;
        const player = S.entities.get(S.playerId);
        void window.__smStartReference({
          pageMs: performance.now(), firstPlayableFrameAt: S.render.firstPlayableFrameAt,
          tick: S.tick, simTime: S.simTime, worldSeed: S.meta?.seed ?? null, wave: S.run?.wave ?? null,
          playerId: S.playerId, position: player?.pos ? { x: player.pos.x, z: player.pos.z } : null,
          rotation: player?.rot ?? null, entities: S.entities.size,
        });
      }
      const i = R.n;
      if (i < N) {
        R.t[i] = now;
        R.tn[i] = performance.now(); // when this callback really ran (the profile is attributed on this clock)
        R.scr[i] = Math.min(255, (S.ui && S.ui.screenStack && S.ui.screenStack.length) || 0);
        R.pres[i] = (S.render && S.render.worldSubmittedFrames) | 0;
        R.flags[i] = (live() ? 1 : 0) | (R.seg << 1);
        const fence = renderOwner?._snapshotFence;
        const presentedTime = fence?.packCount > 0 ? fence.presentedTimeS : NaN;
        const hasPoseClock = Number.isFinite(presentedTime);
        R.sim[i] = hasPoseClock ? presentedTime : (S.simTime || 0);
        if (hasPoseClock && (R.flags[i] & 1) && (R.seg === 1 || R.seg === 2)) R.poseClockFrames++;
        if ((i & 15) === 0 && R.seg) { const d = window.__THREE_GAME_DIAGNOSTICS__; const c = d && d.info ? d.info.calls | 0 : 0; if (c > R.callsMax) R.callsMax = c; }
        const perf = S.perfRuntime;
        if (perf && perf.readFrameSample) {
          const s = perf.readFrameSample(R.sample);
          R.cb[i] = s.callbackMs || 0; R.rnd[i] = s.renderMs || 0; R.ui[i] = s.uiMs || 0;
        }
        R.n = i + 1;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (R.loaf.length >= 6000) return;
          const end = e.startTime + e.duration;
          R.loaf.push({ at: +e.startTime.toFixed(1), ms: +e.duration.toFixed(1), blocking: Math.round(e.blockingDuration || 0),
            layoutMs: e.styleAndLayoutStart ? +(end - e.styleAndLayoutStart).toFixed(1) : 0,
            scripts: (e.scripts || []).map((x) => ({ ms: +x.duration.toFixed(1), invoker: String(x.invoker || '').slice(0, 80), type: x.invokerType,
              fn: x.sourceFunctionName || '', url: String(x.sourceURL || '').replace(/^.*\/(src|scripts|vendor)\//, '$1/').replace(/^https?:\/\/[^/]+\//, ''),
              at: x.sourceCharPosition, forcedLayoutMs: +(x.forcedStyleAndLayoutDuration || 0).toFixed(1), pauseMs: +(x.pauseDuration || 0).toFixed(1) }))
              .sort((a, b) => b.ms - a.ms).slice(0, 5) });
        }
      }).observe({ type: 'long-animation-frame', buffered: false });
      R.loafOk = true;
    } catch (err) { R.loafOk = String(err); }
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (R.tasks.length < 8000) R.tasks.push([+e.startTime.toFixed(1), +e.duration.toFixed(1)]);
      }).observe({ type: 'longtask', buffered: false });
    } catch (_) { /* optional */ }
    let k = 0;
    R.timer = setInterval(() => {
      let g = null; try { g = window.SF.simLaneDiag(); } catch (_) {}
      const pt = g && g.poseTable;
      const c = (g && g.workerClockLastDiagnostics) || {};
      const pw = c.perfWindow || null;
      const row = { t: performance.now(), live: live(), mode: S.mode, ts: S.timeScale, seg: R.seg,
        sim: pt && pt.active ? pt.simTime : S.simTime, cap: (S.render && S.render.frameCap) || 0,
        pw: pw ? pw.index : null, workP50: pw ? pw.workMsP50 : null, workP95: pw ? pw.workMsP95 : null,
        stepP50: pw ? pw.stepMsP50 : null, stepP95: pw ? pw.stepMsP95 : null, screens: (S.ui && S.ui.screenStack && S.ui.screenStack.length) || 0,
        authoritativeTiming: pw?.completeStepSamples == null ? null : {
          timeOriginMs: pw.timeOriginMs, fromMs: pw.startedAtMs, toMs: pw.endedAtMs, wallMs: pw.wallMs,
          samples: pw.completeStepSamples, p50: pw.completeStepMsP50, p95: pw.completeStepMsP95,
          p99: pw.completeStepMsP99, max: pw.completeStepMsMax,
          budgetMs: pw.completeStepBudgetMs, overBudget: pw.completeStepOverBudget,
          unpublished: pw.unpublishedSteps, sampleLimit: pw.timingSampleLimit,
          truncated: pw.timingWindowTruncated === 1,
          keepaliveSamples: pw.keepaliveSamples, keepaliveP95: pw.keepaliveMsP95,
          projectionSamples: pw.projectionSamples, projectionP95: pw.projectionMsP95,
        },
        dyn: S.render && Number.isFinite(S.render.dynResScale) ? S.render.dynResScale : null };
      if (window.__smAb) { const d = window.__THREE_GAME_DIAGNOSTICS__; row.calls = d && d.info ? d.info.calls : null; }
      if (k++ % 10 === 0) {
        row.flightStep = c.flightStep ?? g?.flightStep ?? null;
        row.laneError = g?.error ?? null;
        row.outcomeProducer = c.requiredOutcomes ?? null;
        row.combatDrawPackets = g?.combatDrawPackets ?? null;
        row.foreground = document.hasFocus() && document.visibilityState === 'visible';
        let hostile = 0;
        try { for (const e of S.entities.values()) if (e && e.type === 'ship' && e.id !== S.playerId && e.alive !== false) hostile++; } catch (_) {}
        row.ships = hostile; row.ents = S.entities && S.entities.size;
        row.wave = S.run && Number.isInteger(S.run.wave) ? S.run.wave : null;
        row.arena = (S.run && S.run.arenaId) || null;
        row.sector = (S.world && S.world.currentSectorId) || null;
        const r = S.render && S.render.renderer;
        const d = window.__THREE_GAME_DIAGNOSTICS__;
        row.calls = d && d.info ? d.info.calls : (r && r.info && r.info.render ? r.info.render.calls : null);
      }
      R.samples.push(row);
    }, 50);
  }, GPU_PASS_DIAGNOSTIC ? Math.min(3000, SECONDS * 1000) : 0);

  // ---- how fast is this thread right now? A fixed arithmetic loop, timed on the main thread at the
  // menu (machine nearly idle) and again in the fight. A fight figure well under the menu figure
  // means the game's own threads and the GPU are pulling the processor's clock down (a 15 W chip
  // shares one power budget), or the thread is being descheduled: either way every function in the
  // frame is slower by that ratio, and no per-function fix explains it.
  const cpuSpeed = async () => {
    const r = await cdp.send('Runtime.evaluate', { returnByValue: true, expression: `(() => { let best = 0; for (let rep = 0; rep < 5; rep++) { const a = performance.now(); let x = 0; let n = 0; while (performance.now() - a < 6) { for (let i = 0; i < 2000; i++) x += Math.sqrt(x + i); n++; } best = Math.max(best, n / (performance.now() - a)); } return Math.round(best * 100) / 100; })()` }).catch(() => null);
    return r && r.result ? r.result.value : null;
  };
  report.cpuSpeed = { menu: 0 };
  for (let i = 0; i < 3; i++) { report.cpuSpeed.menu = Math.max(report.cpuSpeed.menu, (await cpuSpeed()) || 0); await sleep(250); }

  // ---- start the route on the game's own launch seam (Electron forbids query strings) ----
  const launchRoute = async () => {
    if (ROUTE === 'swarm') {
      return page.evaluate(async ([round, arena, hull, fixtureSeed]) => {
        const { swarmStartAtRound, swarmArcadeSeedFor } = await import('/src/data/swarmLadder.js');
        const L = await import('/src/ui/crucibleLaunch.js');
        const { SWARM_RULESET } = await import('/src/data/swarmMode.js');
        const start = swarmStartAtRound(String(round));
        const arenaId = (arena && L.crucibleArenaIdForName(arena)) || L.CRUCIBLE_ARENA_ID;
        const seed = fixtureSeed ?? (swarmArcadeSeedFor(arenaId) || L.freshSeed());
        const args = { seed, arenaId, ruleset: SWARM_RULESET, startWave: start.startWave };
        const setup = hull ? L.crucibleHullSetupFor({ hullId: hull, ...args }) : L.crucibleSetupFor({ starterId: L.CRUCIBLE_DEFAULT_STARTER_ID, ...args });
        if (!setup.ok) return { ok: false, issues: (setup.issues || []).map((i) => i.message) };
        const access = window.SF.state.settings && window.SF.state.settings.accessibility;
        if (access) access.firstLightOffered = true;
        if (fixtureSeed != null) window.__sm.referenceArmed = true;
        L.requestCrucibleRun(window.SF.bus, setup, SWARM_RULESET);
        return { ok: true, wave: start.startWave, arenaId, seed: setup.value.seed,
          hull: setup.value.hullId, loadout: setup.value.loadout };
      }, [ROUND, ARENA, HULL, REFERENCE ? SEED : null]).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
    }
    return page.evaluate(async ([sector, seed, reference]) => {
      const { applyDevSectorJump } = await import('/src/systems/devSectorJump.js');
      if (reference) window.__sm.referenceArmed = true;
      const r = await applyDevSectorJump({ searchParams: new URLSearchParams(`sector=${sector}&seed=${seed}`),
        state: window.SF.state, bus: window.SF.bus, registry: window.SF.registry });
      return { ok: !!r.launched || !!r.targetSectorId, seed, ...r };
    }, [SECTOR, SEED, REFERENCE]).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
  };
  const isLive = () => page.evaluate(() => {
    const s = window.SF.state;
    return s.mode === 'flight' && Number.isFinite(s.render && s.render.firstPlayableFrameAt) && s.timeScale > 0;
  }).catch(() => false);
  const beginRoute = async (referenceStarted = null, confirmForeground = null) => {
    const t0 = Date.now();
    if (ROUTE === 'swarm') {
      await page.waitForFunction(() => {
        const ui = window.SF.registry && window.SF.registry.get && window.SF.registry.get('ui');
        const m = ui && (ui.screenManager || ui.manager);
        return !!(m && typeof m.hasScreen === 'function' && m.hasScreen('crucibleDraft'));
      }, null, { timeout: 120000 }).catch(() => {});
    }
    if (GPU_PASS_DIAGNOSTIC) await page.evaluate(() => { window.__sm.gpuDiagnosticArmed = true; });
    await confirmForeground?.();
    report.launch = await launchRoute();
    console.log('launch', JSON.stringify(report.launch));
    if (!report.launch || report.launch.ok === false) fail(`route did not launch: ${JSON.stringify(report.launch)}`);
    while (!(referenceStarted ? report.inputFixture : await isLive())) {
      await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {});
      if (Date.now() - t0 > 300000) {
        await page.screenshot({ path: join(OUT, 'no-flight.png') }).catch(() => {});
        fail(`no live flight after 300 s (mode ${await page.evaluate(() => window.SF.state.mode).catch(() => '?')})`);
      }
      if (referenceStarted) {
        const failure = await Promise.race([referenceStarted, sleep(500)]);
        if (failure) throw failure;
      } else await sleep(500);
    }
    report.loadS = +((Date.now() - t0) / 1000).toFixed(1);
  };
  if (!REFERENCE) await beginRoute();

  // ---- assert the configuration before a single number is judged ----
  const readFlightConfig = () => page.evaluate((native720) => {
    const S = window.SF.state; const v = (S.settings && S.settings.video) || {};
    const r = S.render && S.render.renderer;
    const gl = native720 ? r?.getContext?.() : null;
    return { gpu: S.render.gpu || null, backend: r?.backend?.constructor?.name ?? r?.constructor?.name ?? null,
      focused: document.hasFocus(), visibility: document.visibilityState, renderGraphUnavailable: S.render.renderGraphUnavailable === true,
      canvas: r && r.domElement ? [r.domElement.width, r.domElement.height] : null,
      pixelRatio: r && r.getPixelRatio ? r.getPixelRatio() : null, frameCap: S.render.frameCap, displayHz: S.render.displayHz || null,
      ...(native720 ? { drawingBuffer: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null,
        worldRaster: S.render.readWorldRaster?.() ?? null } : {}),
      renderScaleOverride: S.render.renderScaleOverride ?? null,
      video: { qualityMode: v.qualityMode, qualityPreset: v.qualityPreset, resolution: v.resolution,
        frameCap: v.frameCap, bloom: v.bloom, shadows: v.shadows, vsync: v.vsync,
        renderGraph: v.renderGraph, particleQuality: v.particleQuality, postFx: v.postFx, nocturne: v.nocturne,
        engineTrails: v.engineTrails, energyMaterials: v.energyMaterials },
      gpuTimersOn: !!(S.render.gpuTimers && S.render.gpuTimers.getCapability && S.render.gpuTimers.getCapability().enabled) };
  }, NATIVE_720_REFERENCE);
  report.config = await readFlightConfig();
  const rasterOverride = EVAL_FILE ? report.config.renderScaleOverride : null;
  const validateRaster = (config) => {
    if (!smoothProbeRasterMatches(config, WANT, rasterOverride)) {
      fail(`drawing raster differs from ${JSON.stringify({ ...WANT, renderScaleOverride: rasterOverride })}: ${JSON.stringify({
        resolution: config.video.resolution, renderScaleOverride: config.renderScaleOverride, canvas: config.canvas, pixelRatio: config.pixelRatio,
      })}`);
    }
    if (NATIVE_720_REFERENCE) {
      const mismatch = smoothProbeNative720Mismatch(config);
      if (mismatch) fail(`${mismatch}. Observed ${JSON.stringify({ gpu: config.gpu,
        drawingBuffer: config.drawingBuffer, worldRaster: config.worldRaster })}`);
    }
  };
  if (!REFERENCE) validateRaster(report.config);
  console.log('config', JSON.stringify(report.config));
  if (!REFERENCE && report.config.gpu?.tier !== 'integrated') fail(`GPU tier is ${report.config.gpu?.tier}, his is integrated`);
  const validateReferenceConfig = () => {
    if (report.config.gpu?.tier !== 'integrated') fail(`reference GPU tier is ${report.config.gpu?.tier}, expected integrated`);
    const high = REFERENCE_PRESET === 'high';
    const expected = { qualityMode: 'manual', qualityPreset: REFERENCE_PRESET, frameCap: 60, resolution: WANT.resolution,
      bloom: true, shadows: high, vsync: true, renderGraph: high, particleQuality: high ? 'high' : 'medium', postFx: true,
      nocturne: true, engineTrails: true, energyMaterials: true };
    const mismatches = Object.entries(expected).filter(([key, value]) => report.config.video[key] !== value);
    if (mismatches.length) fail(`reference video settings differ: ${JSON.stringify(mismatches)}`);
    validateRaster(report.config);
    if (report.config.frameCap !== 60) fail(`reference effective cap differs: ${report.config.frameCap}`);
    if (!report.config.focused || report.config.visibility !== 'visible') fail('reference window must be focused and visible');
    if (high && report.config.renderGraphUnavailable) fail('reference render graph is unavailable');
    report.config.ownerSettings = 'isolated reference profile';
  };
  if (REFERENCE) {
    report.config.panel = await app.evaluate(({ BrowserWindow, screen }) => {
      const window = BrowserWindow.getAllWindows()[0];
      const display = screen.getDisplayMatching(window.getBounds());
      return { width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
        scaleFactor: display.scaleFactor, nominalHz: display.displayFrequency ?? null };
    });
  } else if (ownerSettings && ownerSettings.video) {
    for (const k of ['qualityMode', 'qualityPreset', 'resolution', 'frameCap', 'bloom', 'shadows']) {
      if (ownerSettings.video[k] !== undefined && bootVideo[k] !== ownerSettings.video[k]) {
        report.notes.push(`${k}: the saved profile says ${ownerSettings.video[k]}, the game booted it as ${bootVideo[k]}`);
      }
      if (report.config.video[k] !== bootVideo[k]) report.notes.push(`the game itself changed ${k}: ${bootVideo[k]} -> ${report.config.video[k]} before the fight`);
    }
    report.config.ownerSettings = 'copied';
  } else {
    report.config.ownerSettings = 'not found (game defaults)';
    report.notes.push('his settings file was not found; the game\'s default video settings were used');
  }

  // ---- scheduling: what a focused player's game gets, applied to this never-focused window ----
  const gamePids = async () => app.evaluate(({ app: a }) => [{ pid: process.pid, type: 'Browser' }, ...a.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type }))]).catch(() => []);
  const schedule = async (focused) => {
    const procs = (await gamePids()).filter((x, i, all) => Number.isInteger(x.pid) && all.findIndex((y) => y.pid === x.pid) === i);
    const pids = procs.map((x) => x.pid);
    const ABOVE = os.constants.priority.PRIORITY_ABOVE_NORMAL; const NORMAL = os.constants.priority.PRIORITY_NORMAL;
    // An unfocused window: every process at normal priority except the GPU process, which Chromium itself keeps above normal.
    const priorityApplied = focused ? processScheduling.setPriorityClass(pids, ABOVE)
      : processScheduling.setPriorityClass(procs.filter((x) => x.type !== 'GPU').map((x) => x.pid), NORMAL);
    const throttling = await processScheduling.setPowerThrottlingOptOut(pids, focused);
    const renderer = procs.find((x) => x.type === 'Tab');
    return { focused, processes: pids.length, priorityApplied, throttlingOptOut: throttling.applied, ok: focused ? throttling.ok && priorityApplied === pids.length : true,
      rendererPriority: renderer ? processScheduling.readPriorityClass(renderer.pid) : null, detail: throttling.detail };
  };
  report.scheduling = { mode: SCHEDULING, judgedAs: SCHEDULING === 'unfocused' ? 'unfocused' : 'focused' };
  if (SCHEDULING !== 'unfocused') {
    report.scheduling.applied = await schedule(true);
    console.log('scheduling', JSON.stringify(report.scheduling.applied));
    if (!report.scheduling.applied.ok) report.notes.push(`focused scheduling was not fully applied (${report.scheduling.applied.detail}): the judged rows may be an unfocused window's`);
  }

  // ---- the judged window: dense input, segments alternating his cap / cap lifted ----
  const vp = { w: WANT.w, h: WANT.h };
  const hand = createHand(cdp, vp);
  if (ROUTE === 'adventure') hand.setAim(() => ({ x: vp.w * 0.86, y: vp.h * 0.5 })); // fly one way: out across the sector edge
  if (!REFERENCE) hand.start();
  // --ab: every switch of every group is set (the active group to on/off, the others ON, the
  // shipped game); returns the page clock so segments can be matched to frames.
  const setSeg = (seg, cap, abOn = null, abGroup = 0) => page.evaluate(([s, c, groups, on, g]) => {
    const S = window.SF.state; const v = S.settings && S.settings.video;
    if (v && c != null) { v.frameCap = c; try { window.SF.bus.emit('settings:changed', { section: 'video', key: 'frameCap' }); } catch (_) {} }
    if (groups && on != null) {
      const live = (globalThis.__sfRfx ||= {});
      groups.forEach((names, i) => { for (const name of names) live[name] = i === g ? on : true; });
    }
    window.__sm.seg = s;
    return performance.now();
  }, [seg, cap, AB, abOn, abGroup]);
  const metrics = async () => {
    const m = await cdp.send('Performance.getMetrics').catch(() => null);
    const o = {}; for (const x of (m && m.metrics) || []) o[x.name] = x.value;
    return { at: o.Timestamp, task: o.TaskDuration, script: o.ScriptDuration, layout: o.LayoutDuration, style: o.RecalcStyleDuration };
  };
  await page.evaluate(() => { window.__SF_POSE_AGE__ && window.__SF_POSE_AGE__.reset(); try { window.SF.state.perfRuntime.setHitchAttributionEnabled(true); } catch (_) {} });
  const freezeBefore = await page.evaluate(() => (window.__SF_FREEZE_LOG__ || []).length).catch(() => 0);
  // ---- optional main-thread profile: started before the judged window (the start itself can hitch) ----
  const profSyncs = [];
  const profSync = async () => {
    // A named 12 ms spin at a known performance.now(): the samples that land in it tie the profiler's clock to the page's.
    // Through the debugger protocol directly: it is not subject to the page's script policy.
    const r = await cdp.send('Runtime.evaluate', { returnByValue: true, expression: `(function ${SMOOTH_PROFILE_SYNC_FN}() { const a = performance.now(); let x = 0; while (performance.now() - a < 12) x += Math.sqrt(x + 1); return { a, b: performance.now() }; })()` }).catch(() => null);
    if (r && r.result && r.result.value) profSyncs.push(r.result.value);
  };
  let profiling = false;
  if (PROFILE) {
    try {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: PROFILE_INTERVAL_US });
      await cdp.send('Profiler.start');
      profiling = true;
      await sleep(400);
      await profSync();
      await sleep(200);
    } catch (e) { report.notes.push(`profile could not start: ${String(e).slice(0, 120)}`); }
  }
  let cpu0 = REFERENCE ? null : cpuTimes();
  await app.evaluate(({ app: a }) => a.getAppMetrics().length).catch(() => 0);
  const segments = [];
  const speedSamples = [];
  let relaunches = 0;
  const playTape = async (inputStart, judgedEnd) => {
    let pauseDone = false; let notFlying = 0;
    const pauseAt = inputStart + SECONDS * 1000 * 0.42;
    let beat = 0;
    while (Date.now() < judgedEnd) {
      const phase = beat % 6;
      if (!TURRET) hand.down('KeyW');
      if (ROUTE !== 'adventure') {
        if (phase === 1 || phase === 2) hand.down('KeyA'); else hand.up('KeyA');
        if (phase === 3) hand.down('KeyD'); else hand.up('KeyD');
      }
      const fire = phase !== 4 && (!REFERENCE || ROUTE !== 'swarm' || phase !== 5);
      hand.trigger(fire);
      const powerKey = phase === 2 ? ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'][Math.floor(beat / 6) % 5] : null;
      if (powerKey) hand.tap(powerKey);
      if (phase === 5 && ROUTE !== 'adventure') hand.releaseAll();
      if (REFERENCE) report.inputFixture.beats.push({
        beat, atMs: Date.now() - inputStart, thrust: !TURRET,
        turn: ROUTE === 'swarm' ? [0, -1, -1, 1, 0, 0][phase] : 0,
        fire, powerKey,
      });
      beat++;
      const beatEnd = REFERENCE ? Math.min(inputStart + beat * 1200, judgedEnd) : judgedEnd;
      await sleep(Math.min(1200, Math.max(0, beatEnd - Date.now())));
      if (REFERENCE) continue;
      // One deliberate pause and resume (Esc, two seconds, Esc), like a player checking something.
      if (!pauseDone && Date.now() >= pauseAt && await isLive()) {
        pauseDone = true;
        hand.releaseAll();
        hand.tap('Escape');
        await sleep(2000);
        const paused = await page.evaluate(() => !(window.SF.state.timeScale > 0)).catch(() => false);
        report.pause = { paused };
        if (paused) {
          hand.tap('Escape');
          await sleep(700);
          if (!(await isLive())) await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {});
        }
      }
      // Take a level-up pick / next round / respawn if the run stopped on a screen.
      await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {});
      // The Run Over plate keeps mode 'flight', and its Again (back to round 1) is not the round
      // this route measures: a dead pilot counts as not flying, so the route's own round relaunches.
      const mode = await page.evaluate(() => {
        const plate = document.querySelector('.sf-runover__again');
        const m = window.SF.state.mode;
        return m === 'flight' && plate && plate.offsetParent ? 'run-over' : m;
      }).catch(() => 'flight');
      notFlying = mode === 'flight' || mode === 'loading' ? 0 : notFlying + 1;
      if (ROUTE === 'swarm' && notFlying >= 4) {
        notFlying = 0; relaunches++;
        if (relaunches <= 3) {
          report.notes.push(`relaunch ${relaunches} at ${Math.round((Date.now() - (judgedEnd - SECONDS * 1000)) / 1000)} s into the judged window: ${mode}`);
          await page.screenshot({ path: join(OUT, `relaunch-${relaunches}.png`) }).catch(() => {});
        }
        await launchRoute().catch(() => {});
        // A relaunch loads for tens of seconds with the old plate still mounted: wait for the new
        // round to go live before judging again, or every check would relaunch it once more.
        for (const until = Date.now() + 120000; Date.now() < until && Date.now() < judgedEnd && !(await isLive());) {
          await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {}); await sleep(1000);
        }
      }
    }
    hand.releaseAll();
  };
  let stopTrace;
  let traceSyncPageMs;
  const startTrace = async () => {
    stopTrace = await startBoundedDiagnosticTrace(cdp, [
      '__metadata', 'toplevel', 'devtools.timeline', 'v8', 'disabled-by-default-v8.gc',
      'gpu', 'viz', 'blink.user_timing',
      ...(TRACE_DEEP ? ['cc', 'disabled-by-default-devtools.timeline.invalidationTracking'] : []),
    ]);
    // A named mark at a known page time ties the trace clock to the page clock.
    const mark = await cdp.send('Runtime.evaluate', { returnByValue: true, expression: "performance.mark('__smTraceSync').startTime" }).catch(() => null);
    traceSyncPageMs = mark && mark.result ? Number(mark.result.value) : NaN;
  };
  let inputStart;
  let judgedEnd;
  let playing;
  let referenceMetricsStart;
  let displayTrace;
  const startPlaying = () => {
    if (TRACE_DISPLAY) {
      displayTrace = import('./lib/chromiumDisplayTrace.mjs')
        .then(({ startChromiumDisplayTrace }) => startChromiumDisplayTrace(cdp, {
          out: OUT, durationMs: Math.max(250, Math.min(6000, SECONDS * 1000)),
        }))
        .catch(error => {
          report.displayTrace = { ok: false, reason: String(error?.message || error) };
          return null;
        });
    }
    inputStart = Date.now();
    judgedEnd = inputStart + SECONDS * 1000;
    playing = referenceTape ? sleep(SECONDS * 1000) : playTape(inputStart, judgedEnd);
  };
  if (REFERENCE) {
    if (TRACE && !TRACE_DISPLAY) await startTrace();
    let displayActivator;
    if (DISPLAY_WITNESS) {
      const { armSmoothDisplayWitness } = await import('./lib/smoothDisplayWitness.mjs');
      const hwnd = await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0];
        window.setAlwaysOnTop(true);
        window.show();
        window.focus();
        const handle = window.getNativeWindowHandle();
        return `0x${handle.readBigUInt64LE().toString(16)}`;
      });
      const { OwnedNativeWindowActivator } = await import('./lib/performanceLifecycleProbe.mjs');
      displayActivator = await OwnedNativeWindowActivator.create(app.process(), {
        label: 'reference game', nativeWindowHandle: BigInt(hwnd).toString(),
      });
      try {
        report.displayForeground = await displayActivator.activate();
        displayWitness = await armSmoothDisplayWitness(page, { exe: DISPLAY_WITNESS, hwnd, out: OUT, seconds: SECONDS });
      } catch (error) {
        await displayActivator.close();
        throw error;
      }
    }
    if (ACCEPTED_PICTURE_CAMERA) {
      pictureWitnessPending = true;
      report.acceptedPictureCamera = await withPlaywrightDeadline(8_000,
        () => new Error('Accepted picture witness did not arm'),
        () => page.evaluate(observeSmoothPicture, { wave: ROUND, capacity: 180 + Math.ceil(SECONDS * 65) }));
      pictureWitnessPending = report.acceptedPictureCamera.status === 'armed';
    }
    if (GPU_FRAME_LIMIT) {
      const { installGpuFrameAdmissionProbe } = await import('./lib/gpuFrameAdmissionProbe.mjs');
      const installed = await page.evaluate(installGpuFrameAdmissionProbe, { maxOutstanding: GPU_FRAME_LIMIT });
      report.gpuFrameAdmission = { installed };
      if (!installed?.installed) fail(`GPU frame admission did not install (${installed?.reason ?? 'unknown'})`);
    }
    let signalStarted;
    let starting = false;
    const referenceStarted = new Promise((resolve) => { signalStarted = resolve; });
    await page.exposeFunction('__smStartReference', async (start) => {
      if (playing || starting) return;
      starting = true;
      let startBoundary = 'first playable frame callback';
      try {
        if (displayActivator) {
          report.displayForegroundAtFlight = await displayActivator.activate();
          start.firstPlayableCallbackMs = start.pageMs;
          start.pageMs = await page.evaluate(() => performance.now());
          startBoundary = 'first playable frame with native foreground confirmed';
        }
      } catch (error) {
        signalStarted(error);
        return;
      }
      report.inputFixture = referenceTape ? { start, startBoundary,
        clock: 'authoritative gameplay tick', tapeSha256: referenceTapeSha256, beats: [] }
        : { start, startBoundary,
        approach: ROUTE === 'swarm' ? 'turn-in-place' : 'forward',
        aim: ROUTE === 'swarm' ? 'orbiting cursor from a fresh hand clock' : 'fixed sector-edge aim',
        cadenceMs: 1200, clock: 'wall time', beats: [] };
      if (!referenceTape) hand.start();
      startPlaying();
      cpu0 = cpuTimes();
      referenceMetricsStart = metrics();
      signalStarted();
    });
    try {
      await beginRoute(referenceStarted, displayActivator ? async () => {
        report.displayForegroundAtLaunch = await displayActivator.activate();
      } : null);
    } finally {
      await displayActivator?.close();
    }
    report.config = { ...await readFlightConfig(), panel: report.config.panel };
    validateReferenceConfig();
  } else {
    startPlaying();
    if (TRACE && !TRACE_DISPLAY) await startTrace();
  }
  // The ordinary probe reads the cap chosen by the game. The reference row stays pinned at 60.
  const ownerCap = Number.isFinite(report.config.video.frameCap) ? report.config.video.frameCap : 0;
  const takeCensus = async (windowName, duration = 3500) => {
    await page.evaluate(installSmoothCensus);
    await sleep(duration);
    const census = await page.evaluate(collectSmoothCensus);
    writeFileSync(join(OUT, 'census.json'), JSON.stringify(census, null, 1));
    writeFileSync(join(OUT, 'census.txt'), formatSmoothCensus(census, { title: `${ROUTE}${ROUTE === 'swarm' ? ` round ${ROUND}` : ''}`, windowName }));
    report.census = census ? { file: 'census.txt', window: windowName, drawsPerFrame: census.drawsPerFrame, materialChangesPerFrame: census.materialChangesPerFrame, programChangesPerFrame: census.programChangesPerFrame,
      uniformCallsPerFrame: census.uniformCallsPerFrame, bufferSubDataPerFrame: census.gl.bufferSubData || 0, sceneNodes: census.scene.nodes, visibleNodes: census.scene.visibleNodes } : null;
    console.log(`smooth probe census in ${join(OUT, 'census.txt')}`);
  };
  const activeCensus = ACTIVE_CENSUS && (async () => {
    try {
      await page.waitForFunction((round) => {
        const s = window.SF.state;
        if (s.mode !== 'flight' || s.timeScale <= 0 || s.run?.phase !== 'active' || s.run.wave !== round) return false;
        let ships = 0;
        for (const e of s.entities.values()) {
          if (e.type === 'ship' && e.id !== s.playerId && e.alive !== false && ++ships >= 4) return true;
        }
        return false;
      }, ROUND, { timeout: 9000 });
      await takeCensus('active flight', 1800);
    } catch (e) { report.notes.push(`active census failed: ${String(e).slice(0, 200)}`); }
  })();
  const deckReplay = DECK_REPLAY && (async () => {
    try {
      const { compareFoundryDeckOrder, compareFoundryActiveChunks } = await import('./lib/foundryDeckReplay.mjs');
      await page.waitForFunction((round) => {
        const s = window.SF.state;
        return s.mode === 'flight' && s.run?.phase === 'active' && s.run.wave === round && s.tick >= 240;
      }, ROUND, { timeout: 10000 });
      if (ACTIVE_CHUNKS_REPLAY) {
        await page.screenshot({ path: join(OUT, 'chunk-replay-before.png') });
        report.deckReplay = await page.evaluate(compareFoundryActiveChunks);
        await page.screenshot({ path: join(OUT, 'chunk-replay-after.png') });
      } else {
        report.deckReplay = await page.evaluate(compareFoundryDeckOrder, { pointGuard: POINT_GUARD_REPLAY });
      }
    } catch (e) { report.deckReplay = { ok: false, reason: String(e).slice(0, 240) }; }
  })();
  let which = 0;
  if (AB) await page.evaluate(() => { window.__smAb = true; }).catch(() => {});
  if (AB) report.ab = { groups: AB, off: 'asis', on: 'lift', cap: LIFT_CAP || ownerCap, settleMs: SETTLE_MS, segmentS: SEGMENT_S, windows: [] };
  const judgedStart = Date.now();
  let lastAbGroup = -1;
  let firstJudgedPageMs = report.inputFixture?.start?.pageMs ?? null;
  while (Date.now() < judgedEnd) {
    // --ab: OFF segments ride the 'asis' slot and ON segments the 'lift' slot, both at one cap;
    // the groups take the judged time in turn (each starts on an OFF segment).
    const abGroup = AB ? Math.min(AB.length - 1, Math.floor(((Date.now() - judgedStart) / (SECONDS * 1000)) * AB.length)) : 0;
    if (AB && lastAbGroup !== abGroup) { lastAbGroup = abGroup; which = 0; }
    const lifted = AB ? which % 2 === 1 : LIFT_CAP > 0 && which % 2 === 1;
    const segCap = AB ? (LIFT_CAP || ownerCap) : lifted ? LIFT_CAP : ownerCap;
    if (!REFERENCE) {
      await setSeg(3, segCap, AB ? lifted : null, abGroup); // settle: not judged
      await sleep(SETTLE_MS);
      // Only run the CPU speed loop in an unjudged settle.
      if (await isLive()) { const sp = await cpuSpeed(); if (sp > 0 && await isLive()) speedSamples.push(sp); }
      validateRaster(await readFlightConfig());
    }
    const pageT0 = REFERENCE ? null : await setSeg(lifted ? 2 : 1, null);
    firstJudgedPageMs ??= pageT0;
    const m0 = REFERENCE ? await referenceMetricsStart : await metrics();
    const segEnd = REFERENCE ? judgedEnd : Math.min(judgedEnd, Date.now() + SEGMENT_S * 1000);
    await sleep(Math.max(0, segEnd - Date.now()));
    const m1 = await metrics();
    validateRaster(await readFlightConfig());
    segments.push({ mode: lifted ? 'lift' : 'asis', m0, m1 });
    if (AB) report.ab.windows.push({ group: abGroup, on: lifted, t0: pageT0, t1: await page.evaluate(() => performance.now()).catch(() => pageT0 + SEGMENT_S * 1000) });
    which++;
  }
  // Every switch back on (the shipped game) for the tail: pictures, GPU timers, census.
  await activeCensus;
  await deckReplay;
  if (GPU_PASS_DIAGNOSTIC) {
    report.gpu = await page.evaluate(() => window.__sm.finishGpuDiagnostic?.() ?? { status: 'never-armed' })
      .catch((error) => ({ status: String(error).slice(0, 120) }));
    const endPageMs = REFERENCE && firstJudgedPageMs !== null ? firstJudgedPageMs + SECONDS * 1000
      : await page.evaluate(() => performance.now()).catch(() => null);
    report.gpu.judgedWindow = { startPageMs: firstJudgedPageMs, endPageMs };
  }
  await setSeg(0, ownerCap, AB ? true : null, -1);
  await playing;
  if (GPU_FRAME_LIMIT) {
    report.gpuFrameAdmission.measured = await page.evaluate(() => {
      const gate = globalThis.__SF_GPU_FRAME_ADMISSION__;
      const final = gate?.read();
      gate?.stop();
      return final ?? null;
    });
  }
  const referenceBounds = REFERENCE && {
    start: report.inputFixture.start.pageMs, end: report.inputFixture.start.pageMs + SECONDS * 1000,
  };
  if (referenceTape) {
    const result = await page.evaluate(async () => {
      const reply = await window.SF.laneRpc('probeState', {});
      return { authority: reply?.result?.referenceInputTape ?? null, pageTimeOrigin: performance.timeOrigin };
    }).catch(() => null);
    const proof = report.referenceTape.authority = result?.authority ?? null;
    if (proof?.status === 'complete' && Number.isFinite(result.pageTimeOrigin)) {
      const start = proof.start?.wallMs - result.pageTimeOrigin;
      const end = proof.comparison?.wallMs - result.pageTimeOrigin;
      if (start >= referenceBounds.start && end <= referenceBounds.end && end > start) {
        report.referenceTape.measuredWindow = { start, end };
        Object.assign(referenceBounds, { start, end });
      }
    }
    console.log('reference tape', JSON.stringify(report.referenceTape));
  }
  if (pictureWitnessPending) {
    const { columns, rows, ...summary } = await withPlaywrightDeadline(8_000,
      () => new Error('Accepted picture witness did not respond'),
      () => page.evaluate(observeSmoothPicture, { mode: 'finish', bounds: report.referenceTape.measuredWindow }));
    pictureWitnessPending = false;
    report.acceptedPictureCamera = summary;
    if (rows) {
      const file = 'accepted-picture-camera.json';
      writeFileSync(join(OUT, file), JSON.stringify({ timeOrigin: summary.timeOrigin, bounds: summary.bounds, columns, rows }));
      report.acceptedPictureCamera.file = file;
    }
  }
  if (displayWitness) {
    report.display = await displayWitness.finish(referenceBounds);
    console.log('display witness', JSON.stringify({ ok: report.display.ok, reason: report.display.reason,
      fps: report.display.displayedFps, gaps50: report.display.gaps50, unobserved: report.display.unobserved }));
  }
  if (displayTrace) {
    const recorder = await displayTrace;
    if (recorder) report.displayTrace = await recorder.finish(displayWitness ? {
      dxgiPath: join(OUT, 'display-dxgi.ndjson'), browserPath: join(OUT, 'display-world-frames.json'),
    } : {});
  }
  if (REFERENCE) {
    report.authorityWindow = await page.evaluate(([a, b]) => window.__SF_LANE_FLIGHT_TIMING__?.(a, b),
      [referenceBounds.start, referenceBounds.end]).catch(() => null);
    report.referenceEnd = await page.evaluate(() => {
      const { state } = window.SF;
      return { tick: state.tick, simTime: state.simTime, mode: state.mode, phase: state.run?.phase ?? null,
        wave: state.run?.wave ?? null, playerAlive: state.entities.get(state.playerId)?.alive ?? null,
        runOver: Boolean(document.querySelector('.sf-runover__again')?.offsetParent) };
    }).catch(() => null);
  }
  // A picture of the fight with enemies on the field, straight after the judged window (never inside it).
  {
    const enemies = () => page.evaluate(() => { const S = window.SF.state; let n = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship' && e.id !== S.playerId && e.alive !== false) n++; } catch (_) {} return S.mode === 'flight' && S.timeScale > 0 ? n : -1; }).catch(() => -1);
    if (!referenceTape) {
      if (!TURRET) hand.down('KeyW');
      hand.trigger(true);
    }
    for (let i = 0; i < 16 && (await enemies()) < 3; i++) await sleep(500);
    if ((await enemies()) >= 1) {
      report.packetPicture = await page.evaluate(() => {
        const { state, registry } = window.SF;
        const { render } = state;
        const view = render.combatActors;
        const owner = registry.get('render');
        const set = owner._foundrySet;
        const foundry = set?.root;
        const deck = foundry?.getObjectByName('Foundry steel plating');
        const deckProperties = deck?.material && owner.renderer?.properties?.get(deck.material);
        const worldToHall = deckProperties?.uniforms?.foundryWorldToHall?.value;
        const matches = [];
        for (const actor of view?.entities.values() ?? []) {
          if (!actor.data?.trafficRole) continue;
          const mesh = render.meshes?.get(actor.id);
          matches.push({ id: actor.id, generation: actor.occupantGeneration, role: actor.data.trafficRole,
            recipe: actor.visualRecipe?.key, status: mesh?.userData?.authoredAssetState,
            preparedRecipe: mesh?.userData?.foundryPreparedRecipeKey ?? null,
            drawn: mesh?.visible === true && mesh.userData?.combatActorEpoch === view.epoch });
        }
        return { frame: render.worldSubmittedFrames, epoch: view?.epoch, traffic: matches,
          foundrySet: { arenaId: state.run?.arenaId, attached: foundry?.parent === render.scene,
            visible: foundry?.visible === true, deckVisible: deck?.visible === true, deckCount: deck?.count ?? null,
            anchor: set?.center ? { x: set.center.x, z: set.center.z } : null,
            rootTranslation: foundry?.matrixWorld.elements.slice(12, 15) ?? null,
            frameOrigin: owner._frameMembrane?.origin ?? null,
            storedLight: set?.lightBakeStats ?? null,
            deckProgram: deckProperties?.currentProgram?.id ?? null,
            storedLightDials: deckProperties?.uniforms?.foundryDials?.value.toArray() ?? null,
            worldToHallTranslation: worldToHall?.elements.slice(12, 15) ?? null },
          beams: render.combatBeams?.beams.length ?? 0, graphPrep: render.startupGpuResidency?.post ?? null,
          foundryReserve: render.foundryFlightReserve ?? null,
          adventureReserve: render.adventureFlightReserve ?? null,
          reserveCook: render.openingCookLedger?.find(row => row.step === 'live.foundryFlightReserve'
            || row.step === 'live.adventureFlightReserve') ?? null };
      });
      if (ACCEPTED_PICTURE_CAMERA) {
        const worldShot = await withPlaywrightDeadline(5_000,
          () => new Error('Submitted canvas capture did not respond'),
          () => page.evaluate(() => new Promise(resolve => {
            const state = window.SF.state;
            const render = state.render;
            const prior = render.flightFootagePresentHook;
            const finish = result => {
              clearTimeout(timer);
              if (render.flightFootagePresentHook === capture) render.flightFootagePresentHook = prior;
              resolve(result);
            };
            const capture = canvas => {
              try {
                if (canvas && state.render === render && state.mode === 'flight') {
                  finish({ frame: render.worldSubmittedFrames, tick: state.tick,
                    png: canvas.toDataURL('image/png') });
                }
              } catch (error) { finish({ reason: String(error) }); }
              finally { prior?.(canvas); }
            };
            const timer = setTimeout(() => finish({ reason: 'no-submitted-canvas' }), 2_000);
            render.flightFootagePresentHook = capture;
          }))).catch(error => ({ reason: String(error?.message || error) }));
        const { png, ...receipt } = worldShot;
        const prefix = 'data:image/png;base64,';
        if (png?.startsWith(prefix)) {
          receipt.file = 'fight-world.png';
          writeFileSync(join(OUT, receipt.file), Buffer.from(png.slice(prefix.length), 'base64'));
        } else if (!receipt.reason) receipt.reason = 'invalid-canvas-export';
        report.submittedWorldCapture = receipt;
      }
      await page.screenshot({ path: join(OUT, 'fight.png') }).catch(() => {});
    }
  }
  if (SCHEDULING === 'both') {
    // The same fight for a few seconds more, scheduled as the unfocused window this really is.
    report.scheduling.unfocusedApplied = await schedule(false);
    await sleep(400);
    await setSeg(4, null);
    const until = Date.now() + UNFOCUSED_STRETCH_S * 1000;
    let beat = 0;
    while (Date.now() < until) {
      if (!TURRET) hand.down('KeyW'); hand.trigger(beat % 6 !== 4);
      if (beat % 6 === 1) hand.down('KeyA'); else hand.up('KeyA');
      beat++;
      await sleep(Math.min(1200, Math.max(0, until - Date.now())));
      await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {});
    }
    hand.releaseAll();
    await setSeg(0, null);
    report.scheduling.restored = (await schedule(true)).ok;
  }
  let cpuProfile = null;
  if (profiling) {
    await profSync();
    await sleep(100);
    try { cpuProfile = (await cdp.send('Profiler.stop')).profile; } catch (e) { report.notes.push(`profile could not stop: ${String(e).slice(0, 120)}`); }
    await cdp.send('Profiler.disable').catch(() => {});
  }
  const cpu1 = cpuTimes();
  const appCpu = await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => ({ type: m.type, cpu: m.cpu && m.cpu.percentCPUUsage }))).catch(() => []);
  report.relaunches = relaunches;
  const age = await page.evaluate(() => (window.__SF_POSE_AGE__ ? window.__SF_POSE_AGE__.read() : null)).catch(() => null);
  const freezeAfter = await page.evaluate(() => JSON.parse(JSON.stringify(window.__SF_FREEZE_LOG__ || []))).catch(() => []);
  await page.screenshot({ path: join(OUT, 'end.png') }).catch(() => {});
  let traceEvents;
  if (stopTrace) {
    try {
      const { events, bytes } = await stopTrace();
      traceEvents = events;
      report.traceCapture = { ok: true, events: events.length, bytes };
    } catch (error) {
      report.traceCapture = { ok: false, reason: error.message };
      console.log(`smooth probe trace incomplete: ${error.message}`);
    }
  }

  // ---- tail window: GPU time per pass (timer queries are OFF in his build, so never in the judged window) ----
  if (!referenceTape) {
    if (!TURRET) hand.down('KeyW');
    hand.trigger(true);
  }
  // Median of the in-fight samples (one every segment); the single tail reading is the fallback.
  if (!speedSamples.length) { const sp = await cpuSpeed(); if (sp > 0) speedSamples.push(sp); }
  report.cpuSpeed.samples = speedSamples.slice();
  report.cpuSpeed.fight = pct(speedSamples, 0.5);
  report.cpuSpeed.ratio = report.cpuSpeed.menu > 0 && report.cpuSpeed.fight > 0 ? +(report.cpuSpeed.fight / report.cpuSpeed.menu).toFixed(2) : null;
  console.log('cpu speed', JSON.stringify(report.cpuSpeed));
  // A picture of the live fight with its HUD (end.png is often a level-up card): taken here, after
  // the judged window, so the capture's own stall is never measured.
  for (let i = 0; i < 12 && !(await isLive()); i++) { await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {}); await sleep(500); }
  if (await isLive()) { await sleep(1200); await page.screenshot({ path: join(OUT, 'live.png') }).catch(() => {}); }
  if (!GPU_PASS_DIAGNOSTIC && !DEPTH_NORMAL_REPLAY) {
    report.gpu = await page.evaluate(async () => {
      const capture = window.__sm.startGpuCapture();
      if (!capture) return { status: 'unavailable' };
      await new Promise((resolve) => setTimeout(resolve, 5000));
      return capture.finish('tail-window-ended');
    }).catch((error) => ({ status: String(error).slice(0, 120) }));
  }
  if (CENSUS) {
    try {
      // Count a fight, not an empty room: wait (up to 25 s) until the world is live with enemies on the field.
      for (let i = 0; i < 50; i++) {
        const busy = await page.evaluate(() => { const S = window.SF.state; let n = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship' && e.id !== S.playerId && e.alive !== false) n++; } catch (_) {} return S.mode === 'flight' && S.timeScale > 0 ? n : -1; }).catch(() => -1);
        if (busy >= 4) break;
        if (busy < 0) await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {});
        await sleep(500);
      }
      await takeCensus('tail');
    } catch (e) { report.notes.push(`census failed: ${String(e).slice(0, 200)}`); }
  }
  hand.releaseAll(); hand.stop();
  if (DEPTH_NORMAL_REPLAY) {
    try {
      if (!await isLive()) throw new Error('No mounted live fight for the depth-normal replay');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => {
        const { state } = window.SF;
        return state.mode === 'paused' || state.ui?.screenStack?.at(-1) === 'pause';
      }, null, { timeout: 8000 });
      const { frames, ...comparison } = await page.evaluate(async () => {
        const { compareDepthNormals } = await import('/scripts/lib/depthNormalReplay.mjs');
        return compareDepthNormals();
      });
      report.depthNormalsReplay = { ...comparison, pictures: {} };
      for (const variant of ['baseline', 'candidate']) for (const crop of ['frame', 'floor', 'player']) {
        const url = frames?.[variant]?.[crop];
        if (!url) continue;
        const path = `depth-normals-${variant}-${crop}.png`;
        writeFileSync(join(OUT, path), Buffer.from(url.slice('data:image/png;base64,'.length), 'base64'));
        (report.depthNormalsReplay.pictures[variant] ||= {})[crop] = path;
      }
    } catch (error) {
      report.depthNormalsReplay = { ok: false, reason: String(error?.message || error).slice(0, 300) };
    }
  }

  // ---- collect ----
  const raw = await page.evaluate(() => {
    const R = window.__sm; R.on = false; clearInterval(R.timer);
    const n = R.n;
    return { n, t: Array.from(R.t.subarray(0, n)), tn: Array.from(R.tn.subarray(0, n)), scr: Array.from(R.scr.subarray(0, n)), pres: Array.from(R.pres.subarray(0, n)), flags: Array.from(R.flags.subarray(0, n)),
      cb: Array.from(R.cb.subarray(0, n)).map((x) => +x.toFixed(2)), rnd: Array.from(R.rnd.subarray(0, n)).map((x) => +x.toFixed(2)),
      ui: Array.from(R.ui.subarray(0, n)).map((x) => +x.toFixed(2)), sim: Array.from(R.sim.subarray(0, n)),
      poseClockFrames: R.poseClockFrames, callsMax: R.callsMax, loaf: R.loaf, loafOk: R.loafOk, tasks: R.tasks, samples: R.samples };
  });
  report.end = await page.evaluate(() => {
    const g = window.SF.simLaneDiag(); const S = window.SF.state;
    return { clock: g.workerClockLastDiagnostics ? { perfWindow: g.workerClockLastDiagnostics.perfWindow, staleAckRecoveries: g.workerClockLastDiagnostics.staleAckRecoveries } : null,
      laneError: g.error ?? null, outcomeProducer: g.workerClockLastDiagnostics?.requiredOutcomes ?? null,
      maxApplyMs: g.workerApplyMaxMs, dynResScale: S.render.dynResScale ?? null, frameCap: S.render.frameCap,
      canvas: S.render.renderer && S.render.renderer.domElement ? [S.render.renderer.domElement.width, S.render.renderer.domElement.height] : null };
  }).catch(() => null);

  // ---- is this the fight it claims to be? ----
  const inReferenceBounds = (ms) => !REFERENCE || (ms >= referenceBounds.start && ms <= referenceBounds.end);
  const judgedSamples = raw.samples.filter((s) => (s.seg === 1 || s.seg === 2) && inReferenceBounds(s.t));
  if (REFERENCE) for (let i = 0; i < raw.n; i++) {
    if (!inReferenceBounds(raw.t[i])) raw.flags[i] = 0;
  }
  const rich = judgedSamples.filter((s) => s.ships !== undefined);
  const refuseFight = (why) => {
    if (REFERENCE) {
      writeFileSync(join(OUT, 'samples.json'), JSON.stringify(raw.samples));
      if (cpuProfile) writeFileSync(join(OUT, 'main.cpuprofile'), JSON.stringify(cpuProfile));
      if (traceEvents) writeFileSync(join(OUT, 'trace.json'), JSON.stringify(traceEvents));
    }
    fail(why);
  };
  const laneError = report.end?.laneError ?? rich.find((sample) => sample.laneError)?.laneError;
  if (laneError) refuseFight(`simulation lane failed during capture (${laneError})`);
  if (referenceTape) {
    const proof = report.referenceTape.authority;
    if (proof?.status !== 'complete' || proof.appliedCommands !== report.referenceTape.commands
        || proof.comparison?.relativeTick !== report.referenceTape.lastRelativeTick
        || !proof.start?.sha256 || !proof.comparison?.sha256 || !report.referenceTape.measuredWindow) {
      refuseFight('the authority did not commit the complete input tape');
    }
  }
  report.authority = {
    firstFlightStep: rich.find((sample) => sample.flightStep)?.flightStep ?? null,
    lastFlightStep: rich.findLast((sample) => sample.flightStep)?.flightStep ?? null,
    firstCombatDrawPackets: rich.find((sample) => sample.combatDrawPackets)?.combatDrawPackets ?? null,
    lastCombatDrawPackets: rich.findLast((sample) => sample.combatDrawPackets)?.combatDrawPackets ?? null,
  };
  if (REFERENCE && (report.display?.foregroundLostUpdates > 0 || rich.some((sample) => sample.foreground === false))) {
    refuseFight('reference window lost foreground during the comparison');
  }
  report.fight = {
    wave: [Math.min(...rich.map((s) => s.wave ?? Infinity)), Math.max(...rich.map((s) => s.wave ?? -Infinity))],
    arenas: [...new Set(rich.map((s) => s.arena).filter(Boolean))], sectors: [...new Set(rich.map((s) => s.sector).filter(Boolean))],
    shipsMedian: pct(rich.map((s) => s.ships), 0.5), shipsMax: Math.max(0, ...rich.map((s) => s.ships || 0)),
    entsMedian: pct(rich.map((s) => s.ents), 0.5), drawCallsMedian: pct(rich.map((s) => s.calls).filter((c) => c > 0), 0.5) || raw.callsMax, drawCallsMax: raw.callsMax,
    liveFraction: (() => { let a = 0; let b = 0; for (let i = 1; i < raw.n; i++) { const sg = (raw.flags[i] >> 1) & 3; if (sg !== 1 && sg !== 2) continue; const d = raw.t[i] - raw.t[i - 1]; b += d; if (raw.flags[i] & 1) a += d; } return b > 0 ? +(a / b).toFixed(2) : 0; })(),
  };
  console.log('fight', JSON.stringify(report.fight));
  if (!(report.fight.drawCallsMax > 0 || report.fight.drawCallsMedian > 0)) refuseFight('the scene drew nothing (0 draw calls): not a fight');
  // An --ab run compares live frames only, OFF against ON in adjacent segments; a round-6 pilot dies
  // and relaunches, so it asks for less live time (its pairs need live frames on both sides).
  if (report.fight.liveFraction < (AB ? 0.25 : 0.5)) refuseFight(`the world was live only ${Math.round(report.fight.liveFraction * 100)} % of the judged window`);
  if (ROUTE === 'swarm') {
    const wantArena = report.launch.arenaId;
    if (!report.fight.arenas.includes(wantArena)) fail(`arena is ${report.fight.arenas.join(',') || 'unknown'}, wanted ${wantArena}`);
    if (!(report.fight.wave[1] >= ROUND)) fail(`reached round ${report.fight.wave[1]}, wanted ${ROUND}`);
    if (!(report.fight.shipsMax >= 1)) fail('no enemy ship was ever alive');
  } else {
    if (!report.fight.sectors.includes(SECTOR)) fail(`sector is ${report.fight.sectors.join(',') || 'unknown'}, wanted ${SECTOR}`);
    report.fight.crossedBoundary = report.fight.sectors.length > 1;
  }

  // ---- observed submission intervals ----
  const { t, pres, flags } = raw;
  const liveAt = new Uint8Array(raw.n);
  for (let i = 0; i < raw.n; i++) liveAt[i] = flags[i] & 1;
  // A non-live blink shorter than 250 ms (hit-stop) is still the live world.
  for (let i = 0; i < raw.n;) {
    if (liveAt[i]) { i++; continue; }
    let j = i; while (j < raw.n && !liveAt[j]) j++;
    if (i > 0 && j < raw.n && t[j] - t[i] < 250) for (let k = i; k < j; k++) liveAt[k] = 1;
    i = j;
  }
  const liveSpans = []; // [start, end] in page ms
  let becameLiveAt = -Infinity;
  const frames = [];
  let prev = -1;
  for (let i = 1; i < raw.n; i++) {
    if (!inReferenceBounds(t[i])) { prev = -1; continue; }
    if (liveAt[i] && !liveAt[i - 1]) { becameLiveAt = t[i]; liveSpans.push([t[i], t[i]]); }
    if (liveAt[i] && liveSpans.length) liveSpans.at(-1)[1] = t[i];
    if (i === 1 && liveAt[0]) liveSpans.push([t[0], t[1]]);
    if (pres[i] === pres[i - 1]) continue;
    if (prev >= 0) {
      const seg = (flags[i] >> 1) & 3;
      const a = liveAt[prev]; const b = liveAt[i];
      if ((a || b) && (seg === 1 || seg === 2)) {
        const edge = !(a && b);
        const kind = edge || t[i] - becameLiveAt < TRANSITION_S * 1000 ? 'transition' : 'steady';
        // A frame that straddles a pause: the game may stop presenting while paused, so the present
        // interval would count the whole pause. Use the longest gap between animation callbacks instead.
        let ms = t[i] - t[prev];
        if (edge) { ms = 0; for (let k = prev + 1; k <= i; k++) ms = Math.max(ms, t[k] - t[k - 1]); }
        frames.push({ at: +t[prev].toFixed(1), ms: +ms.toFixed(2), mode: seg === 2 ? 'lift' : 'asis', kind, cb: raw.cb[i], i0: prev, i1: i });
      }
    }
    prev = i;
  }
  const inLive = (ms) => liveSpans.some(([a, b]) => ms >= a - 20 && ms <= b + 20);
  // ---- owners: the long animation frame under each long submission interval ----
  const ownerOf = (f) => {
    const a = f.at; const b = f.at + f.ms;
    let best = null; let bestOv = 0;
    for (const L of raw.loaf) {
      const ov = Math.min(b, L.at + L.ms) - Math.max(a, L.at);
      if (ov > bestOv) { bestOv = ov; best = L; }
    }
    if (!best || bestOv < Math.min(25, f.ms * 0.25)) {
      return { kind: 'outside JavaScript', what: 'main thread idle: GPU, compositor or the operating system held the frame' };
    }
    const scriptMs = best.scripts.reduce((s, x) => s + x.ms, 0);
    const forced = best.scripts.reduce((s, x) => s + x.forcedLayoutMs, 0);
    const top = best.scripts[0];
    const name = top ? `${top.fn || top.invoker} ${top.url}`.trim() : '';
    const second = best.scripts[1] ? `; then ${best.scripts[1].fn || best.scripts[1].invoker} ${best.scripts[1].url} ${Math.round(best.scripts[1].ms)} ms` : '';
    const rest = best.ms - scriptMs - best.layoutMs;
    let kind = 'script';
    if (forced >= best.ms * 0.3) kind = 'forced layout';
    else if (best.layoutMs >= best.ms * 0.4) kind = 'style and layout';
    else if (rest >= best.ms * 0.5) kind = 'outside JavaScript inside the frame (collector, GPU call or compositor)';
    return { kind, what: `${name} ${top ? Math.round(top.ms) + ' ms' : ''}${second}`.trim(), loafMs: best.ms, scriptMs: +scriptMs.toFixed(0),
      forcedLayoutMs: +forced.toFixed(0), layoutMs: +best.layoutMs.toFixed(0) };
  };
  const stats = (rows) => {
    const ms = rows.map((f) => f.ms);
    const total = ms.reduce((s, v) => s + v, 0);
    return { frames: rows.length, seconds: +(total / 1000).toFixed(1), fps: total > 0 ? +(rows.length / (total / 1000)).toFixed(1) : null,
      p50: pct(ms, 0.5), p95: pct(ms, 0.95), p99: pct(ms, 0.99), max: ms.length ? +Math.max(...ms).toFixed(1) : null,
      atLeast50: ms.filter((v) => v >= 50).length,
      over50: ms.filter((v) => v > 50).length, over100: ms.filter((v) => v > 100).length,
      cbP50: pct(rows.map((f) => f.cb), 0.5), cbP95: pct(rows.map((f) => f.cb), 0.95) };
  };
  report.modes = {};
  for (const mode of ['asis', 'lift']) {
    const rows = frames.filter((f) => f.mode === mode);
    if (!rows.length) continue;
    const segs = segments.filter((s) => s.mode === mode && s.m0.at && s.m1.at);
    const wall = segs.reduce((s, x) => s + (x.m1.at - x.m0.at), 0);
    const sum = (k) => segs.reduce((s, x) => s + (x.m1[k] - x.m0[k]), 0);
    const hitches = rows.filter((f) => f.ms > 50).sort((x, y) => y.ms - x.ms).map((f) => ({ ...f, owner: ownerOf(f) }));
    report.modes[mode] = {
      all: stats(rows), steady: stats(rows.filter((f) => f.kind === 'steady')), transitions: stats(rows.filter((f) => f.kind === 'transition')),
      busy: wall > 0 ? { fraction: +(sum('task') / wall).toFixed(3), script: +(sum('script') / wall).toFixed(3), layoutAndStyle: +((sum('layout') + sum('style')) / wall).toFixed(3) } : null,
      hitches,
    };
  }
  // ---- --ab: per group, OFF/ON over the judged segments, adjacent-pair ratios, per-side proof ----
  // (draw calls and resolution scale per side show the switch really changed the frame).
  if (AB && report.ab.windows.length) {
    const lines = [];
    report.ab.results = [];
    const inWin = (w, at) => at >= w.t0 && at < w.t1;
    for (let g = 0; g < AB.length; g++) {
      const wins = report.ab.windows.filter((w) => w.group === g);
      const rowsOf = (w) => frames.filter((f) => f.kind === 'steady' && inWin(w, f.at));
      const side = (on) => {
        const ws = wins.filter((w) => w.on === on);
        const rows = ws.flatMap(rowsOf);
        const st = stats(rows);
        const smp = raw.samples.filter((x) => x.live && ws.some((w) => inWin(w, x.t)));
        const dyn = smp.map((x) => x.dyn).filter((x) => x != null);
        const calls = smp.map((x) => x.calls).filter((x) => x > 0);
        const over33 = rows.filter((f) => f.ms > 33.4).length;
        return { ...st, over33, over33Share: rows.length ? +(over33 / rows.length).toFixed(3) : null, dynP50: pct(dyn, 0.5), callsP50: pct(calls, 0.5) };
      };
      const pairs = [];
      for (let i = 0; i + 1 < wins.length; i++) {
        if (wins[i].on || !wins[i + 1].on) continue;
        const a = rowsOf(wins[i]); const b = rowsOf(wins[i + 1]);
        if (a.length >= 15 && b.length >= 15) {
          const sa = stats(a); const sb = stats(b);
          pairs.push({ offFps: sa.fps, onFps: sb.fps, offCb: sa.cbP50, onCb: sb.cbP50, fpsRatio: sa.fps > 0 ? +(sb.fps / sa.fps).toFixed(3) : null });
        }
        i++;
      }
      const off = side(false); const on = side(true);
      const res = { group: AB[g], off, on, pairs, onFasterPairs: pairs.filter((x) => x.fpsRatio > 1).length };
      report.ab.results.push(res);
      const col = (v, n) => String(v ?? '-').padEnd(n);
      const fmt = (label, x) => `${col(label, 12)}${col(x.fps, 7)}${col(x.over33Share, 7)}${col(x.p50, 7)}${col(x.p95, 7)}${col(x.max, 8)}${col(x.over33, 6)}${col(x.over100, 6)}${col(`${x.cbP50}/${x.cbP95}`, 12)}${col(x.callsP50, 7)}${col(x.dynP50, 6)}${x.frames}`;
      lines.push(`A/B [${AB[g].join(',')}]: ${ROUTE}${ROUTE === 'swarm' ? ` round ${ROUND}` : ''}, ${wins.length} segments of ${SEGMENT_S} s, cap ${report.ab.cap}, steady live frames`,
        `${col('side', 12)}${col('fps', 7)}${col('>33%', 7)}${col('p50', 7)}${col('p95', 7)}${col('max', 8)}${col('>33', 6)}${col('>100', 6)}${col('cb p50/95', 12)}${col('draws', 7)}${col('res', 6)}frames`,
        fmt('switch OFF', off), fmt('switch ON', on),
        `pairs OFF->ON fps: ${pairs.map((x) => `${x.offFps}->${x.onFps}`).join(', ')}; ON faster in ${res.onFasterPairs} of ${pairs.length}`, '');
    }
    writeFileSync(join(OUT, 'ab.txt'), `${lines.join('\n')}\n`);
    for (const l of lines) console.log(`smooth probe ${l}`);
  }
  // ---- the unfocused stretch (scheduling "both"): the same fight as a background window ----
  if (SCHEDULING === 'both') {
    const rows = []; let last = -1;
    for (let i = 1; i < raw.n; i++) {
      if (pres[i] === pres[i - 1]) continue;
      if (last >= 0 && ((flags[i] >> 1) & 7) === 4 && ((flags[last] >> 1) & 7) === 4 && liveAt[i] && liveAt[last]) rows.push({ ms: +(t[i] - t[last]).toFixed(2), cb: raw.cb[i] });
      last = i;
    }
    report.unfocused = rows.length >= 30 ? stats(rows) : null;
  }
  // The cap the game itself chose while left alone.
  {
    const caps = {};
    for (const s of raw.samples) if (s.seg === 1 && s.live) caps[s.cap] = (caps[s.cap] || 0) + 1;
    const total = Object.values(caps).reduce((a, b) => a + b, 0);
    report.capChosen = Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, +(v / Math.max(1, total)).toFixed(2)]));
  }
  // ---- main-thread long tasks while the world was live ----
  {
    const judged = (ms) => raw.samples.some((s) => (s.seg === 1 || s.seg === 2) && Math.abs(s.t - ms) < 400);
    const liveTasks = raw.tasks.filter(([at]) => inLive(at) && judged(at)).sort((a, b) => b[1] - a[1]);
    report.longTasks = { over50: liveTasks.length, longestMs: liveTasks.length ? liveTasks[0][1] : 0,
      top: liveTasks.slice(0, 8).map(([at, ms]) => ({ at, ms, owner: ownerOf({ at, ms }) })) };
    const holes = [];
    for (let i = 1; i < raw.samples.length; i++) {
      const gap = raw.samples[i].t - raw.samples[i - 1].t;
      if (gap > 150 && (raw.samples[i].seg === 1 || raw.samples[i].seg === 2)) holes.push({ at: +raw.samples[i - 1].t.toFixed(0), ms: +gap.toFixed(0), liveBefore: raw.samples[i - 1].live, liveAfter: raw.samples[i].live });
    }
    report.timerHoles = holes.sort((a, b) => b.ms - a.ms).slice(0, 12);
  }
  // ---- world speed and worker step ----
  {
    // Use the pose clock consumed by the renderer, independent of late reliable replies.
    const acc = [{ w: 0, sim: 0 }]; let w = 0; let sim = 0;
    const ok = (k) => liveAt[k] && (((flags[k] >> 1) & 3) === 1 || ((flags[k] >> 1) & 3) === 2);
    for (let k = 1; k < raw.n; k++) {
      if (!ok(k - 1) || !ok(k)) continue;
      const dt = (t[k] - t[k - 1]) / 1000; const ds = raw.sim[k] - raw.sim[k - 1];
      // Keep long wall gaps. The time lost before the next live frame is part
      // of playing the fight. Skip clock resets and replaced runs.
      if (!(dt > 0) || ds < 0 || ds > 8) continue;
      w += dt; sim += ds; acc.push({ w, sim });
    }
    let worst = null;
    if (w >= 10) {
      for (let i = 0; i < acc.length; i += 5) {
        const j = acc.findIndex((d, k) => k > i && d.w - acc[i].w >= 10);
        if (j < 0) break;
        const v = (acc[j].sim - acc[i].sim) / (acc[j].w - acc[i].w);
        if (worst == null || v < worst) worst = v;
      }
    }
    const windows = new Map();
    for (const s of judgedSamples) if (s.pw != null && (s.stepP50 != null || s.authoritativeTiming)) windows.set(s.pw, s);
    const ws = [...windows.values()];
    const timingWindows = ws.filter((s) => s.authoritativeTiming).map((s) => s.authoritativeTiming);
    const validP99 = timingWindows.filter((window) => !window.truncated && Number.isFinite(window.p99));
    report.world = { speed: w > 0 ? +(sim / w).toFixed(3) : null, worst10s: worst == null ? null : +worst.toFixed(3),
      liveSeconds: +w.toFixed(1), poseClockFrames: raw.poseClockFrames };
    const exact = report.authorityWindow;
    const exactP99 = exact?.timingWindowTruncated === 0 ? exact.completeStepMsP99 : null;
    report.worker = { windows: ws.length, stepP50: pct(ws.map((s) => s.stepP50), 0.5), stepP95: ws.length ? +Math.max(...ws.map((s) => s.stepP95)).toFixed(1) : null,
      workP50: pct(ws.map((s) => s.workP50), 0.5), workP95: ws.length ? +Math.max(...ws.map((s) => s.workP95)).toFixed(1) : null,
      completeStepWorstWindowP99: exactP99 ?? (validP99.length ? Math.max(...validP99.map((window) => window.p99)) : null),
      timingScope: exactP99 == null ? 'completed worker windows observed during the judged interval' : 'exact judged interval',
      authoritativeTimingWindows: timingWindows };
  }
  report.freeze = { logEntries: Math.max(0, freezeAfter.length - freezeBefore), episodes: freezeAfter.slice(freezeBefore),
    dataAgeMaxMs: age ? age.worstDataAgeMs : null, silentHoldMs: age ? age.worstSilentHoldMs : null,
    netPoseAgeMs: age ? age.worstNetPoseAgeMs : null, uncoveredStopMs: age ? age.worstUncoveredDataAgeMs : null };
  // ---- how busy was the machine with other things ----
  {
    const total = cpu1.total - cpu0.total; const idle = cpu1.idle - cpu0.idle;
    const game = appCpu.reduce((s, m) => s + (Number(m.cpu) || 0), 0);
    const cores = os.cpus().length;
    // Electron reports each process as a share of the WHOLE machine (all cores = 100).
    report.machine = { cores, busyFraction: total > 0 ? +(1 - idle / total).toFixed(3) : null, gameShareOfMachine: +(game / 100).toFixed(3),
      otherLoadFraction: total > 0 ? +Math.max(0, (1 - idle / total) - game / 100).toFixed(3) : null };
  }
  if (traceEvents) {
    // Main-thread tasks over 50 ms: wall time against thread CPU time (a large gap = descheduled or blocked, not working).
    const ev = traceEvents;
    const names = new Map();
    for (const e of ev) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args && e.args.name);
    const main = [...names.entries()].filter(([, n]) => n === 'CrRendererMain').map(([k]) => k);
    const xs = ev.filter((e) => e.ph === 'X' && e.dur > 0);
    const byMain = main.map((k) => [k, xs.filter((e) => `${e.pid}:${e.tid}` === k).length]).sort((a, b) => b[1] - a[1])[0];
    if (byMain) {
      const mine = xs.filter((e) => `${e.pid}:${e.tid}` === byMain[0]);
      const tops = mine.filter((e) => /RunTask/.test(e.name) && e.dur > 50000).sort((a, b) => b.dur - a.dur).slice(0, 15);
      report.traceLongTasks = tops.map((tk) => {
        const end = tk.ts + tk.dur;
        const kids = mine.filter((e) => e !== tk && e.ts >= tk.ts && e.ts + e.dur <= end + 1 && e.dur > 8000 && !/RunTask/.test(e.name))
          .sort((a, b) => b.dur - a.dur).slice(0, 8).map((e) => {
            const d = (e.args && e.args.data) || {};
            const where = d.functionName ? `${d.functionName} ${String(d.url || '').replace(/^.*\/(src|scripts)\//, '$1/')}:${d.lineNumber}` : (d.type || '');
            return `${e.name}${where ? `(${where})` : ''} ${(e.dur / 1000).toFixed(0)}ms${e.tdur != null ? ` cpu ${(e.tdur / 1000).toFixed(0)}` : ''}`;
          });
        return { wallMs: +(tk.dur / 1000).toFixed(0), cpuMs: tk.tdur != null ? +(tk.tdur / 1000).toFixed(0) : null, parts: kids };
      });
    }
    // What the browser does around the game's JavaScript, per submission, live world only.
    try {
      const sync = ev.find((e) => e.name === '__smTraceSync' && Number.isFinite(e.ts));
      const tb = summarizeSmoothTrace({ events: ev, syncTs: sync ? sync.ts : NaN, syncPageMs: traceSyncPageMs, ticks: { tn: raw.tn, flags }, liveAt, frames });
      writeFileSync(join(OUT, 'trace-breakdown.txt'), formatSmoothTrace(tb, { title: `${ROUTE}${ROUTE === 'swarm' ? ` round ${ROUND}` : ''}, ${SECONDS} s` })
        + (TRACE_DEEP ? formatSmoothInvalidations(summarizeSmoothInvalidations({ events: ev, frames: frames.length, syncTs: sync ? sync.ts : NaN, syncPageMs: traceSyncPageMs, ticks: { tn: raw.tn, flags }, liveAt, frameList: frames })) : ''));
      report.traceBreakdown = tb.ok ? { ok: true, file: 'trace-breakdown.txt', threads: tb.threads.map((t) => ({ thread: t.thread, busyMsPerFrame: t.busyMsPerFrame, self: t.self.slice(0, 12) })) } : { ok: false, why: tb.why };
      console.log(tb.ok ? `smooth probe trace breakdown in ${join(OUT, 'trace-breakdown.txt')}` : `smooth probe trace breakdown NOT MADE: ${tb.why}`);
    } catch (e) { report.notes.push(`trace breakdown failed: ${String(e).slice(0, 160)}`); }
    report.traced = true;
    writeFileSync(join(OUT, 'trace.json'), JSON.stringify(ev));
  }
  // The game's own ten-second frame-rate lines for this run (what the owner's next launch will log):
  // a cross-check of the recorder against this probe's measurement.
  try {
    report.gameFrameRateLog = readFileSync(join(launch.userDataDir, 'frame-rate-log.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean)
      .map((l) => JSON.parse(l)).filter((r) => r.fps != null).map((r) => ({ fps: r.fps, p50: r.p50, p95: r.p95, worst: r.worst, world: r.world, cap: r.cap }));
  } catch (_) { report.gameFrameRateLog = null; }
  if (PROFILE) {
    // ---- per-function tables, live world only, ms per submission ----
    let prof = { ok: false, why: 'the profiler returned nothing' };
    if (cpuProfile) {
      try {
        prof = summarizeSmoothProfile({ profile: cpuProfile, syncs: profSyncs, ticks: { tn: raw.tn, flags, scr: raw.scr }, liveAt, frames,
          refreshMs: 1000 / (Number(report.config.displayHz) || 60) });
      } catch (e) { prof = { ok: false, why: String((e && e.stack) || e).slice(0, 300) }; }
      try { writeFileSync(join(OUT, 'main.cpuprofile'), JSON.stringify(cpuProfile)); } catch (_) { /* evidence only */ }
    }
    const title = `${ROUTE}${ROUTE === 'swarm' ? ` round ${ROUND}` : ''}, ${SECONDS} s, sampled every ${PROFILE_INTERVAL_US} us`;
    writeFileSync(join(OUT, 'profile.json'), JSON.stringify(prof, null, 1));
    writeFileSync(join(OUT, 'profile.txt'), formatSmoothProfile(prof, { title }));
    report.profiled = true;
    report.profile = prof.ok ? { ok: true, file: 'profile.txt', clock: prof.clock, buckets: prof.buckets, entryPoints: prof.entryPoints.slice(0, 8), byFile: prof.byFile.slice(0, 14), self: prof.self.slice(0, 30) } : { ok: false, why: prof.why };
    console.log(prof.ok ? `smooth probe profile: ${prof.buckets.all.frames} live frames, busy ${prof.buckets.all.busyMs} of ${prof.buckets.all.intervalMs} ms per frame (idle ${prof.buckets.all.idleMs}); tables in ${join(OUT, 'profile.txt')}` : `smooth probe profile NOT MADE: ${prof.why}`);
  }
  // An experiment script may leave its own record in window.__smExtra: keep it beside the report.
  if (EVAL_FILE) {
    const extra = await page.evaluate(() => (window.__smExtra ? JSON.parse(JSON.stringify(window.__smExtra)) : null)).catch(() => null);
    if (extra) writeFileSync(join(OUT, 'extra.json'), JSON.stringify({ timeOrigin: await page.evaluate(() => performance.timeOrigin).catch(() => null), ...extra }));
  }
  writeFileSync(join(OUT, 'frames.json'), JSON.stringify(frames));
  writeFileSync(join(OUT, 'loaf.json'), JSON.stringify({ ok: raw.loafOk, frames: raw.loaf, tasks: raw.tasks }));
  writeFileSync(join(OUT, 'samples.json'), JSON.stringify(raw.samples));
  report.ok = !GPU_PASS_DIAGNOSTIC && !ACTIVE_CENSUS && !DECK_REPLAY && !TRACE_DISPLAY;
  if (!report.ok) report.failed = 'This render diagnostic is excluded from performance acceptance.';
  if (report.traceCapture?.ok === false) {
    report.ok = false;
    report.failed = report.traceCapture.reason;
    process.exitCode = 2;
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  for (const [mode, m] of Object.entries(report.modes)) {
    console.log(`smooth probe ${mode === 'asis' ? (REFERENCE ? 'reference 60' : 'as he has it') : `cap lifted to ${LIFT_CAP}`}: ${m.all.fps} submissions/s, interval p50 ${m.all.p50} p95 ${m.all.p95} p99 ${m.all.p99} max ${m.all.max} ms, >50 ms x${m.all.over50}, >100 ms x${m.all.over100}, callback p50 ${m.all.cbP50} p95 ${m.all.cbP95}, busy ${m.busy && m.busy.fraction}`);
  }
  if (report.unfocused) console.log(`smooth probe as an unfocused window (${UNFOCUSED_STRETCH_S} s, his cap): ${report.unfocused.fps} fps, frame p50 ${report.unfocused.p50} p95 ${report.unfocused.p95}, callback p50 ${report.unfocused.cbP50} p95 ${report.unfocused.cbP95}`);
  const completeP99 = report.worker.completeStepWorstWindowP99;
  console.log(`smooth probe world x${report.world.speed} (worst 10 s ${report.world.worst10s}), worker batch mean p50 ${report.worker.stepP50} p95 ${report.worker.stepP95}, complete-step worst window p99 ${completeP99 ?? 'unavailable'} ms, longest task ${report.longTasks.longestMs} ms, freeze log ${report.freeze.logEntries}, load ${report.loadS} s, page errors ${report.errors.length}`);
} catch (e) {
  console.log(e && e.smoothAssert ? `PROBE REFUSED: ${e.message}` : `PROBE FAILED ${String((e && e.stack) || e).slice(0, 800)}`);
  report.ok = false;
  report.failed = String((e && e.message) || e);
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  process.exitCode = 2;
} finally {
  try {
    if (GPU_FRAME_LIMIT) await ownedRuntime?.page?.evaluate(() => globalThis.__SF_GPU_FRAME_ADMISSION__?.stop()).catch(() => {});
    if (pictureWitnessPending && ownedRuntime?.page) {
      await withPlaywrightDeadline(2_000, () => new Error('Accepted picture witness cleanup did not respond'),
        () => ownedRuntime.page.evaluate(observeSmoothPicture, { mode: 'cancel' })).catch(() => {});
    }
    await displayWitness?.finish().catch(() => {});
  } finally {
    if (ownedRuntime) {
      const cleanup = await closeOwnedElectronRuntime(ownedRuntime).catch(error => ({ pass: false, failures: [error.message] }));
      const quitReceipt = cleanup.processMonitor?.messages?.find(row => row.text?.startsWith('[spaceface.quit-prepared]'))?.text;
      report.cleanup = { pass: cleanup.pass, fallback: cleanup.forceClose?.attempted === true, quitReceipt, failures: cleanup.failures };
      if (cleanup.processCloseConfirmed) {
        try {
          launch.cleanup({ runtimeClosed: true });
        } catch (error) {
          report.cleanup.pass = false;
          report.cleanup.failures.push(`isolated Electron profile cleanup failed: ${error.message}`);
        }
      }
      if (!report.cleanup.pass) {
        console.log('isolated runtime cleanup', JSON.stringify(report.cleanup));
        process.exitCode = 2;
      }
      writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
    }
  }
}
