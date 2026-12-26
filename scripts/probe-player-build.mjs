// scripts/probe-player-build.mjs — smoke for the LEAN PLAYER BUNDLE (build/web).
//
// Boots the selected root in headless Chromium or in the desktop Electron shell
// with a disposable profile. The default lean release smoke also checks Again.
// Source roots additionally verify the player, world and simulation clock.
//
//   title → SWARM round 1 flight (screenshot, thrust motion, Esc pause)
//   title → Adventure New Game flight (screenshot, thrust motion, Esc pause)
//   zero console errors; window.SF / __SF_WITNESS__ / __SF_FRAME_TRUTH__ /
//   __SF_POSE_AGE__ all absent
//
//   node scripts/probe-player-build.mjs
//   npm run check:play-route -- --root=build/show-873a4e4 --port=41810 --label=show
import { DESTRUCTIVE_HOLD_MS } from '../src/ui/kit/holdVerb.js';
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdirSync, appendFileSync, existsSync, renameSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { assertIsolatedElectronRootUrl, createIsolatedElectronLaunch } from './lib/electronTestIsolation.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling, withPlaywrightDeadline } from './lib/playwrightCspPolling.mjs';
import { isolatedEvidencePlayerWebRootEnv } from './lib/playerWebRoot.mjs';
import { pressNewGame, pressTitleAction } from './lib/titleRoute.mjs';
import { inspectPlayRouteFrames } from './lib/playRouteFrame.mjs';
import {
  evaluateContextRecovery, evaluateFlightResume, evaluateFocusChange, evaluateSecondEntryFreshness,
  attemptStartupRecovery, findVisibleUiConflicts, readPlayerJourneyUiState, summarizeReleaseEvidence,
} from './lib/playerJourney.mjs';
import { selectSwarmStarterAndGun } from './player-truth/routes.mjs';
import { playerBuildViewport, readPlayerBuildOpening, readPlayerBuildResolution, readPngDimensions, waitForPlayerBuildFlightDom } from './lib/playerBuildResolutionEvidence.mjs';
import { observePlayerFlightCadence } from './lib/playerFlightCadence.mjs';
import { measureInputLatency } from './measure-input-latency.mjs';
import { runFrameLedger, setFrameCostAblation } from './lib/frameCostDiag.mjs';
import {
  evaluateFoundryFirstScreen, foundryFirstScreenLandmarks, readFoundryFirstScreenProjection, readFoundryLightingReceipt,
} from './lib/foundryFirstScreenEvidence.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2).map(arg => arg === '--flight-cadence' ? '--flight-cadence=20' : arg);
const { values } = parseArgs({ args, options: {
  root: { type: 'string' },
  'host-commit': { type: 'string' },
  port: { type: 'string' },
  label: { type: 'string' },
  'baseline-source': { type: 'string' },
  'title-dwell-ms': { type: 'string' },
  'profile-dir': { type: 'string' },
  'setup-dwell-ms': { type: 'string' },
  'route-only': { type: 'boolean' },
  'small-viewport': { type: 'boolean' },
  'adventure-only': { type: 'boolean' },
  'swarm-launch-only': { type: 'boolean' },
  'swarm-again-only': { type: 'boolean' },
  'again-pad-trace': { type: 'boolean' },
  'again-cycles': { type: 'string' },
  'again-fly-s': { type: 'string' },
  'swarm-menu-cycles': { type: 'string' },
  'swarm-arena': { type: 'string' },
  'flight-cadence': { type: 'string' },
  'flight-fire': { type: 'boolean' },
  'input-latency-rate': { type: 'string' },
  'input-latency-samples': { type: 'string' },
  'frame-ledger': { type: 'boolean' },
  sfx: { type: 'string', multiple: true },
  'no-live-footage': { type: 'boolean' },
  electron: { type: 'boolean' },
  'chromium-software': { type: 'boolean' },
  'chromium-hardware': { type: 'boolean' },
  help: { type: 'boolean' },
} });
if (values.help) {
  console.log('Usage: node scripts/probe-player-build.mjs [--root=build/web] [--port=8377] [--label=run] [--route-only [--small-viewport]] [--electron | --chromium-software | --chromium-hardware]');
  console.log('  The default release smoke runs one integrated short player journey: title, Swarm (pause, resume, focus loss, lost graphics context, retire, Again), title return, Adventure (pause).');
  console.log('  --route-only defaults to 1280x720. Add --small-viewport for a 1024x576 route smoke.');
  console.log('  --route-only --adventure-only checks the cold Adventure chooser, launch, flight, thrust and pause.');
  console.log('  --route-only --swarm-launch-only records the ordinary Swarm reveal and then exits.');
  console.log('  --route-only accepts --baseline-source=<overlay> to play the frozen sources through both doors.');
  console.log('  Add --baseline-source=.devshots/<overlay>.json.gz --title-dwell-ms=6000 --setup-dwell-ms=4000 to measure cold Launch to submitted thrust.');
  console.log('  --route-only --swarm-again-only [--again-cycles=10] measures public retirement and Again in one session.');
  console.log('  On a player bundle (no source) each cycle retires from the pause, presses Again and checks the HUD speed reaches 20 within 3 s of W.');
  console.log('  Add --again-pad-trace to record the exact opening seal and packaged shop-pad admission phases.');
  console.log('  --route-only --swarm-menu-cycles=3 retires each run, goes to the Menu, opens the Swarm door and launches round 1 again.');
  console.log('  --route-only --swarm-arena=lagrange_crucible|cryo_drift selects that arena through Play, then records flight and Run Over.');
  console.log('  Add --swarm-launch-only to capture just the selected arena reveal.');
  console.log('  Add --flight-fire to the 20-second cadence check to fly and fire in both openings.');
  console.log('  --route-only --flight-cadence adds source flight intervals to the two-door report.');
  console.log('  For a repeated trusted input-to-world-submission sample, use scripts/measure-input-latency.mjs.');
  console.log('  --route-only --chromium-hardware --flight-cadence=120 records one 120-second native Swarm window.');
  console.log('  --frame-ledger takes a short CPU-profile and structural census on the live fight before each requested cadence window.');
  console.log('  --sfx=hud0|post0|shadow0|world0|lights1|footage0 runs one source cadence ablation.');
  console.log('  --no-live-footage with --flight-cadence disables canvas capture and retains pose history.');
  console.log('  --electron opens the desktop shell with a disposable, inactive profile.');
  console.log('  Windows Electron uses software WebGL unless SPACEFACE_EVIDENCE_HARDWARE_GPU=1.');
  console.log('  --chromium-hardware uses headless Chromium with native D3D11 WebGL on Windows.');
  console.log('  --chromium-hardware --profile-dir=<folder under the OS temp directory> keeps the browser profile; run twice to time a warm second launch.');
  console.log('  SF_CHROMIUM can name an installed Chrome or Chromium executable.');
  process.exit(0);
}
const routeOnly = values['route-only'] === true;
const smallViewport = values['small-viewport'] === true;
const adventureOnly = values['adventure-only'] === true;
const swarmLaunchOnly = values['swarm-launch-only'] === true;
const swarmAgainOnly = values['swarm-again-only'] === true;
const againPadTrace = values['again-pad-trace'] === true;
if (againPadTrace && !swarmAgainOnly) throw new Error('--again-pad-trace requires --swarm-again-only');
const againCycles = Number(values['again-cycles'] ?? 1);
const againFlySeconds = Math.max(0, Number(values['again-fly-s'] ?? 0) || 0);
// The player-bundle thrust line: a ship under real thrust gains ~25 speed per 250 ms sample, so the
// HUD must read at least 20 within 3 s of W. A 1 or a 9 near a long deadline is a bump, not flight.
// A software-WebGL page presents one frame per 1-2 s, so the line also holds within the first three
// frames presented after W: the ship answered at the first pictures the page could show.
const THRUST_PASS_SPEED = 20;
const THRUST_PASS_MS = 3000;
const THRUST_PASS_FRAMES = 3;
// A miss keeps W down (re-pressed at the line, as a keyboard's auto-repeat would) to time the late start.
const THRUST_WATCH_MS = 10000;
const menuCycles = values['swarm-menu-cycles'] === undefined ? 0 : Number(values['swarm-menu-cycles']);
const swarmArena = values['swarm-arena'];
if (swarmArena !== undefined && !['lagrange_crucible', 'cryo_drift'].includes(swarmArena)) {
  throw new Error('Use --swarm-arena=lagrange_crucible or --swarm-arena=cryo_drift');
}
const cadenceSeconds = values['flight-cadence'];
if (cadenceSeconds !== undefined && cadenceSeconds !== '20' && cadenceSeconds !== '120') {
  throw new Error('Use --flight-cadence for the two-door smoke or --flight-cadence=120 for Swarm');
}
const flightCadence = cadenceSeconds !== undefined;
const cadenceBudgetMs = flightCadence ? Number(cadenceSeconds) * 1000 : null;
const matureSwarmCadence = cadenceSeconds === '120';
const flightFire = values['flight-fire'] === true;
if (flightFire && cadenceSeconds !== '20') throw new Error('--flight-fire needs --flight-cadence=20');
const frameLedger = values['frame-ledger'] === true;
const sfx = values.sfx?.[0] ?? null;
if (values.sfx && (values.sfx.length !== 1 || !['hud0', 'post0', 'shadow0', 'world0', 'lights1', 'footage0'].includes(sfx))) {
  throw new Error('Use exactly one supported --sfx variant');
}
const noLiveFootage = values['no-live-footage'] === true || sfx === 'footage0';
const viewport = playerBuildViewport({ routeOnly, smallViewport });
const useElectron = values.electron === true;
const chromiumSoftware = !useElectron && values['chromium-software'] === true;
const chromiumHardware = values['chromium-hardware'] === true;
if (chromiumHardware && (process.platform !== 'win32' || useElectron || chromiumSoftware)) {
  throw new Error('--chromium-hardware requires Windows Chromium without --chromium-software');
}
const profileDir = values['profile-dir'] ? path.resolve(values['profile-dir']) : null;
if (profileDir && !chromiumHardware) throw new Error('--profile-dir requires --chromium-hardware');
const profileInRepo = profileDir ? path.relative(ROOT, profileDir) : null;
if (profileDir && (!profileInRepo || (!profileInRepo.startsWith('..') && !path.isAbsolute(profileInRepo)))) throw new Error('--profile-dir must be outside the repository');
const runtime = useElectron ? 'electron' : 'chromium';
const webRoot = path.resolve(ROOT, values.root ?? (routeOnly ? '.' : 'build/web'));
const sourceRoot = existsSync(path.join(webRoot, 'src', 'main.js'));
const verifyFlightAdapter = chromiumHardware && !sourceRoot && !routeOnly;
const inputLatencyRate = values['input-latency-rate'] === undefined ? null : Number(values['input-latency-rate']);
const inputLatencySamples = Number(values['input-latency-samples'] ?? 200);
// Pinning source for the ordinary two-door check must not select launch-only timing.
const pinnedRoute = values['baseline-source'] !== undefined && routeOnly && sourceRoot
  && !swarmLaunchOnly && !swarmAgainOnly && !swarmArena && !matureSwarmCadence && inputLatencyRate === null
  && values['swarm-menu-cycles'] === undefined;
const coldLaunch = (values['baseline-source'] !== undefined && !pinnedRoute)
  || values['title-dwell-ms'] !== undefined || values['setup-dwell-ms'] !== undefined;
if (adventureOnly && (!routeOnly || swarmLaunchOnly || swarmAgainOnly || swarmArena || coldLaunch
    || inputLatencyRate !== null || flightCadence)) {
  throw new Error('--adventure-only requires --route-only without a Swarm or cadence selection');
}
const baselineSource = values['baseline-source'] ? path.resolve(ROOT, values['baseline-source']) : null;
const titleDwellMs = Number(values['title-dwell-ms'] ?? 0);
const setupDwellMs = Number(values['setup-dwell-ms'] ?? 0);
if (inputLatencyRate !== null && (![30, 60].includes(inputLatencyRate) || !routeOnly || !sourceRoot
    || swarmLaunchOnly || swarmAgainOnly || swarmArena || coldLaunch || flightCadence || smallViewport
    || !Number.isInteger(inputLatencySamples) || inputLatencySamples < 1 || inputLatencySamples > 200)) {
  throw new Error('Input latency requires an isolated 720p source Swarm route, 30 or 60 FPS, and 1–200 attempts');
}
if (values['input-latency-samples'] !== undefined && inputLatencyRate === null) {
  throw new Error('--input-latency-samples requires --input-latency-rate');
}
if (coldLaunch && (!routeOnly || !sourceRoot || !swarmLaunchOnly || smallViewport || swarmArena)) {
  throw new Error('Cold launch evidence requires --route-only --swarm-launch-only at the default Foundry viewport');
}
if ((values['baseline-source'] !== undefined && !baselineSource) || (baselineSource && !existsSync(baselineSource))) {
  throw new Error('--baseline-source must name an existing source overlay');
}
if (![titleDwellMs, setupDwellMs].every(ms => Number.isSafeInteger(ms) && ms >= 0)) {
  throw new Error('Title and setup dwell must be non-negative integer milliseconds');
}
if (swarmArena && (!routeOnly || !sourceRoot || flightCadence)) {
  throw new Error('--swarm-arena requires --route-only on a source checkout and uses the arena route check');
}
if (swarmLaunchOnly && (!routeOnly || !sourceRoot)) {
  throw new Error('--swarm-launch-only requires --route-only on a source checkout');
}
if (swarmAgainOnly && (!routeOnly || swarmLaunchOnly || swarmArena || flightCadence)) {
  throw new Error('--swarm-again-only requires --route-only with no other Swarm capture route');
}
if (againPadTrace && !sourceRoot) throw new Error('--again-pad-trace requires a source checkout');
if (values['swarm-menu-cycles'] !== undefined && (!routeOnly || swarmAgainOnly || swarmLaunchOnly || swarmArena || flightCadence
    || adventureOnly || inputLatencyRate !== null || !Number.isInteger(menuCycles) || menuCycles < 1 || menuCycles > 10)) {
  throw new Error('--swarm-menu-cycles must be an integer from 1 to 10 with --route-only and no other Swarm route');
}
if (values['again-cycles'] !== undefined && (!swarmAgainOnly || !Number.isInteger(againCycles) || againCycles < 1 || againCycles > 10)) {
  throw new Error('--again-cycles must be an integer from 1 to 10 with --route-only --swarm-again-only');
}
if (flightCadence && (!routeOnly || !sourceRoot || swarmLaunchOnly)) {
  throw new Error('--flight-cadence requires --route-only on a source checkout');
}
if (matureSwarmCadence && (!chromiumHardware || smallViewport)) {
  throw new Error('--flight-cadence=120 requires --chromium-hardware at the default 1280x720');
}
if (matureSwarmCadence && values['no-live-footage'] === true) {
  throw new Error('Use --sfx=footage0 for the two-minute footage ablation');
}
if (frameLedger && !flightCadence) {
  throw new Error('--frame-ledger requires --flight-cadence');
}
if (noLiveFootage && !flightCadence) {
  throw new Error('--no-live-footage requires --flight-cadence');
}
if (sfx && (!flightCadence || values['no-live-footage'])) {
  throw new Error('--sfx requires source flight cadence and a single variant');
}
const rootLabel = path.basename(webRoot).replace(/[^\w-]/g, '-') || 'root';
const label = values.label ?? (swarmArena ? `${rootLabel}-${swarmArena}${swarmLaunchOnly ? '-launch' : ''}`
  : swarmLaunchOnly ? `${rootLabel}-swarm-launch`
  : swarmAgainOnly ? `${rootLabel}-swarm-again`
  : menuCycles ? `${rootLabel}-swarm-menu`
  : matureSwarmCadence ? `${rootLabel}-swarm-cadence-120`
  : useElectron ? `${rootLabel}-electron` : rootLabel);
if (!/^[\w-]+$/.test(label)) throw new Error('Use letters, digits, underscores or hyphens for --label');
const requestedPort = values.port === undefined ? null : Number(values.port);
if (requestedPort !== null && (!Number.isInteger(requestedPort) || requestedPort < 1024 || requestedPort > 65535)) {
  throw new Error('--port must be an integer from 1024 to 65535');
}
const OUT = routeOnly || useElectron || values.root || values.label
  ? path.join(ROOT, '.devshots', 'play-route', label)
  : path.join(ROOT, '.devshots', 'player-build');
mkdirSync(OUT, { recursive: true });

// Trace goes to a file as well as stdout: a saturated machine + lock queue can swallow
// stdout capture, and an empty log is worse than no log.
const TRACE_PATH = path.join(OUT, 'smoke-trace.log');
function profileCacheBytes(dir) {
  let bytes = 0;
  const pending = ['ShaderCache', 'GrShaderCache', 'GPUCache', path.join('Default', 'GPUCache')].map(name => path.join(dir, name));
  while (pending.length) {
    const current = pending.pop();
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch (_) { continue; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(full);
      else { try { bytes += statSync(full).size; } catch (_) { /* the file went away */ } }
    }
  }
  return bytes;
}
function trace(message) {
  console.log(message);
  try { appendFileSync(TRACE_PATH, `${new Date().toISOString()} ${message}\n`, { flush: true }); } catch {}
}

if (!inheritedOwnerHoldsLock()) {
  const lockScript = fileURLToPath(new URL('./fleet/game-lock.mjs', import.meta.url));
  const me = fileURLToPath(import.meta.url);
  trace('spawning game-lock child');
  const lock = spawn(process.execPath, [lockScript, 'run', '--', 'node', ...process.execArgv, me, ...process.argv.slice(2)], {
    stdio: 'inherit', windowsHide: true,
  });
  lock.once('error', (error) => trace(`game-lock spawn error: ${error && error.message ? error.message : error}`));
  const [code, signal] = await new Promise((resolve) => lock.once('close', (...result) => resolve(result)));
  trace(`game-lock child exited code=${code} signal=${signal}`);
  if (signal && process.platform !== 'win32') process.kill(process.pid, signal);
  process.exit(code ?? 1);
}

trace(`\n=== probe-player-build ${new Date().toISOString()} ===`);
const startedAt = performance.now();
const doorTimes = {};
async function checkAdventureDoor() {
  stage = 'Adventure launch';
  const selectedAt = performance.now();
  await pressNewGame(page, { timeout: T(180000) });
  doorTimes.adventureSetupMs = Math.round(performance.now() - selectedAt);
  trace('Adventure chooser to interactive setup ' + doorTimes.adventureSetupMs + ' ms');
  const beforeAdventureLaunch = await observeBeforeLaunch();
  await page.getByRole('button', { name: 'Launch', exact: true }).click({ timeout: T(30000) });
  trace('Adventure setup submitted');
  await checkFlight('ADVENTURE', '05-adventure-flight-a.png', '06-adventure-flight-b.png', beforeAdventureLaunch);
  await captureScreen('07-adventure-pause.png');
}
const probeBudgetMs = routeOnly ? 295000 + (againCycles - 1 + menuCycles) * 200000 : 720000;
const T = (ms) => {
  const left = Math.floor(probeBudgetMs - (performance.now() - startedAt));
  if (left <= 0) throw new Error('Play route exceeded its time budget');
  return Math.min(ms, left);
};
const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  trace(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function findFreePort(start) {
  for (let port = start; port < start + 100; port++) {
    const free = await new Promise((resolve) => {
      const s = createNetServer();
      s.once('error', () => resolve(false));
      s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error('no free port');
}

let server;
let browser;
let cacheBytesBefore = null;
let electronApp;
let electronLaunch;
let page;
let desktopGraphics = null;
let stage = 'launch';
let serverLog = '';
let failureState = null;
let swarmSpaceStageEvidence = null;
let foundryFirstScreenEvidence;
let sourceOverlay;
let swarmLaunchEvidence;
let inputLatencyEvidence;
const swarmAgainSoak = againCycles > 1 ? { requested: againCycles, runs: [] } : null;
const launchDwell = coldLaunch ? { titleDwellMs, setupDwellMs } : null;
const frames = [];
const resolutionEvidence = {
  requestedViewportCss: viewport,
  viewportOverride: smallViewport ? 'small-viewport' : null,
  captures: {},
};
const openingEvidence = sourceRoot ? {} : undefined;
const flightCadenceEvidence = flightCadence ? {} : undefined;
const ablation = sfx ? { variant: sfx,
  ...(sfx === 'hud0' ? { scope: 'HUD composition only; ordinary UI updates retained' } : {}),
  doors: {} } : undefined;
const liveFootageAblation = flightCadence ? {
  requested: noLiveFootage,
  status: noLiveFootage ? 'pending' : 'not-requested',
  checks: [],
} : undefined;
// One row per player-bundle thrust check: the sampled speed and control witness while W was held.
const controlTraces = [];
// Player-visible overlay conflicts observed on the journey checkpoints, kept for the release evidence.
const journeyEvidence = { conflicts: [] };
const consoleErrors = [];
// The game's own startup and render warnings ([SpaceFace]/[boot]/[startup]/[render]/[load]) carry the loading verdict a
// player bundle cannot expose any other way (no debug hook): a stalled launch names its blocker here.
const consoleWarnings = [];
// A copy of the page's load report (loadReport.timedOutStages), refreshed from the live page
// before each report write and copied into report.json below. It never fails the run: a timed-out
// load stage is a receipt in the report, not a gate failure.
let loadTimedOutStages = null;
const pendingWarnings = new Set();
const pageErrors = [];
const failedRequests = [];
const httpErrors = [];

async function capture(name, canvasOnly = false) {
  // 45 s: software-rendered Helios frames can take >12 s to encode on a loaded host (12-10 release smoke).
  const options = { path: path.join(OUT, name), type: 'png', timeout: T(45000) };
  // The game canvas fills the viewport. Page capture avoids Playwright's element-stability
  // wait, which can time out while the live canvas is already visibly drawing.
  if (canvasOnly) options.style = '#hud { transition: none !important; opacity: 0 !important; }';
  const output = await page.screenshot(options);
  frames.push(name);
  let observed;
  try {
    observed = await withPlaywrightDeadline(T(2000), () => new Error('Resolution observation did not respond'),
      () => page.evaluate(readPlayerBuildResolution, verifyFlightAdapter && canvasOnly));
  } catch (error) {
    observed = { error: String(error?.message || error).slice(0, 160) };
  }
  resolutionEvidence.captures[name] = { png: readPngDimensions(output), ...observed };
  return output;
}

// Menus and plates arrive in stages: a picture taken the moment a button exists shows half a screen.
// Waits out the finite CSS animations, never longer than 2 s; a failure just takes the picture.
async function settleScreen() {
  try {
    await withPlaywrightDeadline(T(4000), () => new Error('Screen did not settle'), () => page.evaluate(async () => {
      const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
      await frame();
      await frame();
      const finite = document.getAnimations()
        .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime));
      await Promise.race([Promise.allSettled(finite.map(animation => animation.finished)),
        new Promise(resolve => setTimeout(resolve, 2000))]);
    }));
  } catch (_) { /* the picture is still worth taking */ }
}

async function captureScreen(name) {
  if (/(?:pause|run-over)\.png$/.test(name)) await settleScreen();
  let output;
  try { output = await capture(name); }
  catch (error) {
    if (!flightCadence) throw error;
    record('SCREEN_CAPTURE', false, `${name}: ${String(error?.message || error).split('\n')[0]}`);
    return null;
  }
  if (name === '04c-again-controlled.png' || name === '02-swarm-reveal.png') {
    resolutionEvidence.captures[name].foundryLighting = await withPlaywrightDeadline(T(2000),
      () => new Error('Foundry lighting observation did not respond'),
      () => page.evaluate(readFoundryLightingReceipt))
      .catch(error => ({ status: 'unavailable', reason: String(error?.message || error).slice(0, 160) }));
  }
  return output;
}

function readFlightState() {
  // The HUD publishes the ship's speed as #hud[data-speed] (the speed dial left the deck on 12-13);
  // a build from before that still carries the dial's meter.
  const hudRoot = document.querySelector('#hud');
  const published = hudRoot?.getAttribute('data-speed');
  // The slow pass writes the nose bearing beside the speed: both frozen means the HUD reads a dead player.
  const nose = hudRoot?.getAttribute('data-nose') ?? null;
  const reading = published ?? document.querySelector('#hud [role="meter"][aria-label="Speed"]')?.getAttribute('aria-valuenow');
  const speed = reading == null || reading === '' ? null : Number(reading);
  const state = window.SF?.state;
  const player = state?.entities?.get(state.playerId);
  const neighbours = [];
  let bodies = 0;
  for (const entity of state?.entities?.values() ?? []) {
    if (player?.pos && entity !== player && entity.alive && entity.pos && state?.run?.kind !== 'survival') {
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      const gap = Math.hypot(dx, dz) - (entity.radius || 0) - (player.radius || 0);
      if (gap < 95) neighbours.push({ id: entity.id, type: entity.type, gap: Math.round(gap),
        dx: Math.round(dx), dz: Math.round(dz), radius: entity.radius,
        name: entity.data?.name ?? entity.data?.archetypeGlb ?? entity.data?.defId ?? entity.data?.packagedPropFile });
    }
    if (entity !== player && entity.alive
      && (entity.type === 'ship' || entity.type === 'asteroid' || entity.type === 'station')) bodies++;
  }
  // What a player-bundle page shows about who holds the controls: a time-stop dim, the presented mode,
  // a modal body, the focused element, window focus and presented frames (armControlWitness).
  const body = document.body;
  const active = document.activeElement;
  const control = {
    tick: state?.tick ?? null,
    timestop: hudRoot?.getAttribute('data-sf-timestop') ?? null,
    // A held lock's screen point moves with the world: it shows a live sim while the speed reads 0.
    target: hudRoot?.getAttribute('data-target-xy') || null,
    gameMode: body?.dataset?.gameMode ?? null,
    modal: !!(body?.classList.contains('ui-modal-open') || body?.classList.contains('ui-live-screen')),
    active: active && active !== body ? `${active.tagName}${active.id ? '#' + active.id : ''}` : null,
    focus: document.hasFocus(), visibility: document.visibilityState,
    worldHold: !!document.getElementById('sf-world-hold'),
    frames: window.__sfProbeControl?.frames ?? null,
  };
  return { speed, nose, control, time: state?.simTime ?? null, wallAtMs: performance.now(), bodies,
    neighbours: neighbours.sort((a, b) => a.gap - b.gap).slice(0, 6),
    incident: state?.player?.heatLastIncident ?? null,
    arenaId: state?.run?.arenaId ?? null, round: state?.run?.wave ?? null,
    player: player?.alive && player.hullMax > 0 && Number.isFinite(player.pos?.x) && Number.isFinite(player.pos?.z)
      ? { x: player.pos.x, z: player.pos.z, speed: Math.hypot(player.vel?.x ?? 0, player.vel?.z ?? 0) } : null };
}

// Serialized into the page before W goes down: a log of what the page itself saw while W was held
// (window focus, visibility, focus moves, keys and their targets, main-thread long tasks) plus a
// presented-frame count, so a ship that does not answer W names its cause, not only its speed.
function armControlWitness() {
  const witness = window.__sfProbeControl ??= (() => {
    const own = { log: [], frames: 0, t0: performance.now() };
    const name = (el) => (el && el !== document.body ? `${el.tagName}${el.id ? '#' + el.id : ''}` : 'body');
    const note = (kind, extra) => {
      if (own.log.length < 300) own.log.push({ t: Math.round(performance.now() - own.t0), kind, ...extra });
    };
    addEventListener('blur', () => note('blur'));
    addEventListener('focus', () => note('focus'));
    document.addEventListener('visibilitychange', () => note('visibility', { state: document.visibilityState }));
    document.addEventListener('focusin', e => note('focusin', { target: name(e.target) }), true);
    addEventListener('keydown', e => note('keydown', { code: e.code, repeat: e.repeat, target: name(e.target) }), true);
    addEventListener('keyup', e => note('keyup', { code: e.code, target: name(e.target) }), true);
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          note('longtask', { at: Math.round(entry.startTime - own.t0), ms: Math.round(entry.duration) });
        }
      }).observe({ type: 'longtask' });
    } catch { /* the frame count still shows a stalled main thread */ }
    const tick = () => { own.frames++; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    return own;
  })();
  witness.log.length = 0;
  witness.frames = 0;
  witness.t0 = performance.now();
  return witness.t0;
}

async function selectSwarmArena() {
  const timeout = T(15000);
  const arenaPicker = page.getByRole('radiogroup', { name: 'Arena', exact: true });
  const selected = arenaPicker.locator('[role="radio"][aria-checked="true"]:visible');
  await selected.waitFor({ timeout });
  const options = arenaPicker.locator('[role="radio"][data-value]');
  if (await arenaPicker.locator(`[role="radio"][data-value="${swarmArena}"]`).count() !== 1) {
    throw new Error(`The public Arena selector does not offer ${swarmArena}`);
  }
  const available = await options.count();
  const next = arenaPicker.getByRole('button', { name: 'Next arena', exact: true });
  for (let visited = 0; visited < available; visited++) {
    if (await selected.getAttribute('data-value', { timeout }) === swarmArena) {
      record('SWARM_ARENA_SELECTED', true, `${(await selected.innerText({ timeout })).trim()} (${swarmArena})`);
      return;
    }
    if (visited < available - 1) await next.click({ timeout });
  }
  throw new Error(`The visible Arena selector did not select ${swarmArena}`);
}

async function recordSwarmArenaFlight({ arenaId, round }) {
  record('SWARM_ARENA_LIVE', arenaId === swarmArena && round === 1,
    `selected ${swarmArena}, observed ${arenaId ?? 'unknown'} round ${round ?? 'unknown'}`);
  swarmSpaceStageEvidence = await withPlaywrightDeadline(T(3500), () => new Error('Arena stage did not respond'),
    () => page.evaluate(() => {
      const owner = window.SF?.registry?.get('render');
      const sceneStage = owner?._arenaStageSet;
      return { arenaId: sceneStage?.arenaId ?? null, root: sceneStage?.root?.name ?? null,
        mounted: Boolean(sceneStage?.root?.parent && sceneStage.root.parent === owner.scene),
        omitDeck: sceneStage?.omitDeck === true, spaceLevel: sceneStage?.spaceLevel === true,
        authored: sceneStage?.diagnostics?.() ?? null };
    }));
  const { mounted, omitDeck, spaceLevel, authored } = swarmSpaceStageEvidence;
  const landmark = swarmArena === 'cryo_drift' ? authored?.plume : authored?.vortex;
  record('SWARM_SPACE_STAGE', swarmSpaceStageEvidence.arenaId === swarmArena && mounted && omitDeck && spaceLevel
    && authored?.planet === true && landmark === true,
  JSON.stringify(swarmSpaceStageEvidence));
}

async function recordFoundryFirstScreen(projection) {
  if (projection === undefined) {
    try {
      projection = await withPlaywrightDeadline(T(10000), () => new Error('Foundry first-screen projection did not respond'),
        () => page.evaluate(readFoundryFirstScreenProjection, foundryFirstScreenLandmarks()));
    } catch (error) {
      projection = { error: String(error?.message || error).slice(0, 160) };
    }
  }
  const evidence = evaluateFoundryFirstScreen(projection);
  foundryFirstScreenEvidence = evidence;
  const checks = Object.entries(evidence.checks).map(([name, pass]) => `${name}=${pass ? 'PASS' : 'FAIL'}`);
  record('FOUNDRY_FIRST_SCREEN', evidence.pass, evidence.error ??
    [evidence.exact720p ? '1280x720' : 'expected 1280x720 viewport and raster', ...checks].join(', '));
}

async function observeBeforeLaunch() {
  if (!openingEvidence) return null;
  try {
    return await withPlaywrightDeadline(T(2000), () => new Error('Launch clock did not respond'),
      () => page.evaluate(() => ({ atMs: window.performance.now(), timeOriginMs: window.performance.timeOrigin })));
  } catch (_) {
    // The public launch proceeds even when its optional clock observation is unavailable.
    return null;
  }
}

async function observeFlightOpening(door, beforeLaunch, captureReveal) {
  const waitingSince = performance.now();
  // Where the wait goes: watch the loading screen's own stage label (a player-build DOM fact, no dev hook).
  await withPlaywrightDeadline(T(5000), () => new Error('stage watcher did not install'), () => page.evaluate(() => {
    const overlay = document.getElementById('boot-overlay');
    const rows = window.__sfProbeStages = [{ atMs: performance.now(), stage: overlay?.dataset.loadingStage || 'launch' }];
    if (!overlay) return;
    new MutationObserver(() => {
      const stage = overlay.classList.contains('hidden') ? 'revealed' : (overlay.dataset.loadingStage || 'loading');
      if (rows[rows.length - 1].stage !== stage) rows.push({ atMs: performance.now(), stage });
    }).observe(overlay, { attributes: true, attributeFilter: ['data-loading-stage', 'class'] });
  })).catch(() => {});
  const domReadyMark = openingEvidence ? `spaceface:player-build:${door}:dom-ready` : null;
  let flightVeilWaitMs = null;
  try {
    let deadline = waitingSince + T(180000);
    const waitForDoor = (mark) => page.waitForFunction(waitForPlayerBuildFlightDom, mark,
      { timeout: Math.max(1, deadline - performance.now()) }).then(consumePageConditionValue);
    const waitForLaunch = () => waitForDoor(domReadyMark);
    const waitForLaunchAfterRetry = async (retrySince) => {
      deadline = retrySince + T(180000);
      return waitForLaunch();
    };
    let observation = await waitForLaunch();
    // A launch can land on the game's startup-failure pane (a missing admission or failed
    // load stage). The ordinary default journey takes the player's Retry once, then refuses.
    // attemptStartupRecovery owns the one attempt and its row; this adapter owns the page.
    observation = await attemptStartupRecovery({
      observation,
      door,
      verifyFlightAdapter,
      clickRetry: async () => {
        const retry = page.locator('#boot-overlay [data-startup-failure="true"]')
          .getByRole('button', { name: 'Try again', exact: true }).first();
        if (await retry.count() === 0) return false;
        await retry.click({ timeout: T(5000) });
        return true;
      },
      waitForLaunch: waitForLaunchAfterRetry,
      record,
      trace,
      now: () => performance.now(),
    });
    if (observation?.startupFailure) {
      const { code, stage, message, bytesUsed, bytesRequested, bytesLimit, gpuTier, qualityPreset } = observation.startupFailure;
      const budgetNote = bytesLimit != null
        ? ` [texture budget used=${bytesUsed} requested=${bytesRequested} limit=${bytesLimit} gpu=${gpuTier ?? '?'} preset=${qualityPreset ?? '?'}]`
        : '';
      throw new Error(`Loading interrupted (${[stage, code].filter(Boolean).join(' / ') || 'startup'}): ${message || 'no technical detail'}${budgetNote}`);
    }
    flightVeilWaitMs = Math.round(performance.now() - waitingSince);
    doorTimes[door + 'LaunchMs'] = flightVeilWaitMs;
    trace(`${door} flight veil lifted after ${flightVeilWaitMs} ms`);
    try {
      const rows = await page.evaluate(() => window.__sfProbeStages || []);
      if (rows.length) {
        const t0 = rows[0].atMs;
        doorTimes[door + 'Stages'] = rows.map((r, k) => ({ stage: r.stage, atS: Math.round((r.atMs - t0) / 100) / 10,
          forS: Math.round(((rows[k + 1]?.atMs ?? r.atMs) - r.atMs) / 100) / 10 }));
        trace(`${door} loading stages: ` + doorTimes[door + 'Stages'].map(r => `${r.stage} ${r.forS}s`).join(' | '));
      }
    } catch { /* stage timing is diagnostic only */ }
    if (captureReveal) await captureReveal();
  } finally {
    if (openingEvidence) {
      try {
        const receipt = await withPlaywrightDeadline(T(10000), () => new Error('Opening evidence did not respond'),
          () => page.evaluate(readPlayerBuildOpening, { beforeLaunch, domReadyMark, includeLongWork: flightCadence }));
        openingEvidence[door] = { flightVeilWaitMs, ...receipt };
      } catch (error) {
        openingEvidence[door] = { flightVeilWaitMs, error: String(error?.message || error).slice(0, 160) };
      }
    }
  }
}

async function checkLiveFootage(phase, disable = false) {
  try {
    const observation = await withPlaywrightDeadline(T(5000), () => new Error('Live footage recorder did not respond'),
      () => page.evaluate(async (disablePixels) => {
        const { getFlightFootage } = await import('/src/ui/screens/flightFootageCapture.js');
        if (typeof getFlightFootage !== 'function' || !window.SF?.state) {
          throw new Error('Live footage recorder control is unavailable');
        }
        const recorder = getFlightFootage();
        if (typeof recorder?.disablePixelCapture !== 'function') throw new Error('Live footage recorder is unavailable');
        if (disablePixels) {
          recorder.disablePixelCapture();
        }
        const status = recorder.status();
        return {
          pixelCaptureEnabled: status.pixelCaptureEnabled,
          capturing: status.capturing,
          poseFrames: status.poseFrames,
          presentedHookInstalled: typeof window.SF.state.render?.flightFootagePresentHook === 'function',
        };
      }, disable));
    const disabled = observation.pixelCaptureEnabled === false && !observation.capturing && !observation.presentedHookInstalled;
    liveFootageAblation.checks.push({ phase, disabled, ...observation });
    if (!disabled) throw new Error('The live canvas capture is still active');
    liveFootageAblation.status = 'disabled';
    trace(`live canvas capture disabled at ${phase}, ${observation.poseFrames} retained pose frames`);
  } catch (error) {
    liveFootageAblation.status = 'unavailable';
    liveFootageAblation.error = `${phase}: ${String(error.message || error)}`;
    throw new Error(`--no-live-footage unavailable: ${liveFootageAblation.error}`);
  }
}

async function engageFlight() {
  const opening = await page.evaluate(readFlightState);
  if (!opening.player) throw new Error('Player absent at combat activation');
  await page.mouse.move(viewport.width / 2 + 8, viewport.height / 2 + 2);
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(speed => {
      const state = window.SF?.state;
      const player = state?.entities?.get(state.playerId);
      return player?.alive && Math.hypot(player.vel?.x ?? 0, player.vel?.z ?? 0) > speed;
    }, opening.player.speed + 0.5, { timeout: T(5000) });
  } finally {
    await page.keyboard.up('KeyW').catch(() => {});
  }
}

async function selectInputLatencyRate(rate) {
  stage = 'Frame cap setup';
  await page.getByRole('button', { name: 'Settings', exact: true }).click({ timeout: T(15000) });
  const settings = page.locator('[data-screen="settings"]:visible');
  await settings.getByRole('tab', { name: 'Video', exact: true }).click({ timeout: T(15000) });
  await settings.getByLabel('Frame cap', { exact: true }).selectOption(String(rate), { timeout: T(15000) });
  await page.waitForFunction(rate => window.SF?.state?.settings?.video?.frameCap === rate,
    rate, { timeout: T(10000) });
  await settings.getByRole('button', { name: /Back/i }).click({ timeout: T(15000) });
  await page.locator('[data-screen="mainMenu"]:visible').first().waitFor({ timeout: T(15000) });
}

async function readOpaqueSortSample() {
  if (!sourceRoot) return null;
  try {
    return await withPlaywrightDeadline(T(2500), () => new Error('Opaque sort sample did not respond'),
      () => page.evaluate(async () => {
        if (!window.SF) return null;
        const { opaqueSortStats } = await import('/src/render/opaqueStateSort.js');
        const n = (value) => (Number.isFinite(value) ? value : 0);
        return {
          wave: window.SF?.state?.run?.wave ?? null,
          sorts: n(opaqueSortStats.sorts), draws: n(opaqueSortStats.draws),
          switches: n(opaqueSortStats.switches), materialSwitches: n(opaqueSortStats.materialSwitches),
          litMaterials: n(opaqueSortStats.litMaterials), effectMaterials: n(opaqueSortStats.effectMaterials),
          lastTarget: opaqueSortStats.lastTarget ?? null,
          lastDraws: n(opaqueSortStats.lastDraws), lastSwitches: n(opaqueSortStats.lastSwitches),
          lastMaterialSwitches: n(opaqueSortStats.lastMaterialSwitches),
          lastLitMaterials: n(opaqueSortStats.lastLitMaterials),
          lastEffectMaterials: n(opaqueSortStats.lastEffectMaterials),
          passes: (opaqueSortStats.passes ?? []).map((pass) => ({
            target: pass.target, sorts: n(pass.sorts), draws: n(pass.draws), switches: n(pass.switches),
            materialSwitches: n(pass.materialSwitches), litMaterials: n(pass.litMaterials),
            effectMaterials: n(pass.effectMaterials),
          })),
        };
      }));
  } catch (_) {
    return null;
  }
}

function diffOpaqueSortSample(before, after) {
  if (!before || !after) return null;
  const delta = (key) => (Number.isFinite(before[key]) && Number.isFinite(after[key]) ? after[key] - before[key] : null);
  const priorByTarget = new Map((before.passes ?? []).map((pass) => [pass.target, pass]));
  const passes = [];
  for (const pass of after.passes ?? []) {
    const prior = priorByTarget.get(pass.target);
    if (!prior) continue;
    passes.push({
      target: pass.target,
      sorts: pass.sorts - prior.sorts,
      draws: pass.draws - prior.draws,
      switches: pass.switches - prior.switches,
      materialSwitches: pass.materialSwitches - prior.materialSwitches,
      litMaterials: pass.litMaterials - prior.litMaterials,
      effectMaterials: pass.effectMaterials - prior.effectMaterials,
    });
  }
  return {
    wave: after.wave ?? before.wave ?? null,
    sorts: delta('sorts'), draws: delta('draws'), switches: delta('switches'),
    materialSwitches: delta('materialSwitches'), litMaterials: delta('litMaterials'),
    effectMaterials: delta('effectMaterials'), lastTarget: after.lastTarget,
    lastDraws: after.lastDraws, lastSwitches: after.lastSwitches,
    lastMaterialSwitches: after.lastMaterialSwitches, lastLitMaterials: after.lastLitMaterials,
    lastEffectMaterials: after.lastEffectMaterials, passes,
  };
}

function reportOpaqueSortSample(door, cadence, sample) {
  if (!sample) return;
  const drawGroup = (cadence?.frameGroups ?? []).find((row) => row.group === 'renderDrawMs') ?? null;
  const ms = (key) => (Number.isFinite(drawGroup?.[key]) ? drawGroup[key].toFixed(2) : 'n/a');
  const frames = Number.isFinite(cadence?.submits) && cadence.submits > 0 ? cadence.submits : 0;
  const perFrame = (value) => (frames > 0 && Number.isFinite(value) ? (value / frames).toFixed(2) : 'n/a');
  const passes = (sample.passes ?? []).map((pass) => `${pass.target} draws=${pass.draws} `
    + `progSw=${pass.switches} matSw=${pass.materialSwitches} lit=${pass.litMaterials} eff=${pass.effectMaterials}`).join(' | ');
  trace(`OPAQUE_SORT ${door} round ${sample.wave ?? cadence?.startRound ?? '?'}: `
    + `renderDrawMs p50=${ms('p50')} p95=${ms('p95')} ms; per presented frame `
    + `draws=${perFrame(sample.draws)} programSwitches=${perFrame(sample.switches)} `
    + `materialSwitches=${perFrame(sample.materialSwitches)} litMaterials=${perFrame(sample.litMaterials)} `
    + `effectMaterials=${perFrame(sample.effectMaterials)} over ${frames} frames`
    + `${passes ? `; ${passes}` : ''}`);
}

async function captureCadence(door, wait, frameLedgerEvidence = null) {
  if (T(wait) < wait) throw new Error('Insufficient time left for the flight observation');
  let cadenceArmed = false;
  if (flightCadence) {
    try {
      const armed = await withPlaywrightDeadline(T(5000), () => new Error('Flight cadence did not arm'),
        () => page.evaluate(observePlayerFlightCadence, { durationMs: wait }));
      cadenceArmed = armed.status === 'armed';
      if (!cadenceArmed) flightCadenceEvidence[door] = armed;
    } catch (error) {
      flightCadenceEvidence[door] = { status: 'unavailable', reason: String(error?.message || error).slice(0, 160) };
    }
  }
  if (matureSwarmCadence && !cadenceArmed) return;
  const opaqueBefore = flightCadence ? await readOpaqueSortSample() : null;
  try {
    if (flightFire && door === 'SWARM') {
      // Clearing the first wave deals a hand and stops simulation. Exercise
      // the real pick key while the timing window continues to run. Include
      // the deal and its animation in the cost of these twenty seconds.
      const card = page.locator('button.pc__card[data-index="0"]:not([data-chosen]):visible').first();
      const end = performance.now() + wait;
      let picks = 0;
      while (performance.now() < end) {
        if (await card.isVisible()) {
          await page.keyboard.press('1');
          picks++;
        }
        const left = end - performance.now();
        if (left > 0) await page.waitForTimeout(Math.min(220, left));
      }
      if (picks) trace('SWARM chose the first card during live fire ' + picks + ' time(s)');
    } else await page.waitForTimeout(wait);
  } finally {
    const opaqueAfter = flightCadence ? await readOpaqueSortSample() : null;
    if (cadenceArmed) {
      try {
        flightCadenceEvidence[door] = await withPlaywrightDeadline(T(5000), () => new Error('Flight cadence did not respond'),
          () => page.evaluate(observePlayerFlightCadence));
      } catch (error) {
        flightCadenceEvidence[door] = { status: 'unavailable', reason: String(error?.message || error).slice(0, 160) };
      }
      const cadence = flightCadenceEvidence[door];
      const opaqueSort = diffOpaqueSortSample(opaqueBefore, opaqueAfter);
      if (opaqueSort && cadence && typeof cadence === 'object') {
        cadence.opaqueSort = opaqueSort;
        reportOpaqueSortSample(door, cadence, opaqueSort);
      }
      if (Number.isFinite(cadence.startedAtMs) && Number.isFinite(cadence.endedAtMs)) {
        cadence.authoritativeWorker = await withPlaywrightDeadline(T(6000),
          () => new Error('Worker timing did not respond'),
          () => page.evaluate(([start, end]) => window.__SF_LANE_FLIGHT_TIMING__?.(start, end) ?? null,
            [cadence.startedAtMs, cadence.endedAtMs])).catch(() => null);
      }
      // The ledger is read on the live fight before the cadence window is armed, so a run that
      // ends inside the window (the Foundry's start press bites a parked pilot) still records
      // the frame truth, and the profile/census wrappers never sit in the measured frames.
      if (frameLedgerEvidence) cadence.frameLedger = frameLedgerEvidence;
    }
  }
}

// Player bundle, W already down: read the HUD's speed every 250 ms. The check passes on the first
// reading of THRUST_PASS_SPEED inside the line (THRUST_PASS_MS, or the first THRUST_PASS_FRAMES presented
// frames). Past the line a miss presses W again (Playwright sends no auto-repeat; this arrives as the
// repeat a held key sends) and keeps watching to time the start, so the trace separates a lost key (the
// repeat starts the ship) from a held world (it does not).
async function watchThrust(door, before, pressedAtMs) {
  const nodePressedAt = performance.now();
  const atMs = (sample) => Math.round(Number.isFinite(pressedAtMs) && Number.isFinite(sample.wallAtMs)
    ? sample.wallAtMs - pressedAtMs : performance.now() - nodePressedAt);
  const insideLine = (row) => row.t <= THRUST_PASS_MS || (Number.isFinite(row.frames) && row.frames <= THRUST_PASS_FRAMES);
  const series = [];
  let after = before;
  let passedAtMs = null;
  let onLine = false;
  let repressedAtMs = null;
  let lastAtMs = 0;
  for (const stopAt = nodePressedAt + T(THRUST_WATCH_MS); ;) {
    await page.waitForTimeout(250);
    after = await page.evaluate(readFlightState);
    lastAtMs = atMs(after);
    const row = { t: lastAtMs, speed: after.speed, ...after.control };
    series.push(row);
    if (after.speed >= THRUST_PASS_SPEED && after.speed > before.speed) {
      passedAtMs = lastAtMs;
      onLine = insideLine(row);
      break;
    }
    if (performance.now() >= stopAt) break;
    if (repressedAtMs === null && !insideLine(row)) {
      await page.keyboard.down('KeyW');
      repressedAtMs = lastAtMs;
    }
  }
  const witness = await page.evaluate(() => {
    const own = window.__sfProbeControl;
    return own ? { frames: own.frames, log: own.log.slice() } : null;
  }).catch(() => null);
  const row = { door, beforeSpeed: before.speed, passedAtMs, onLine, repressedAtMs, lastAtMs, series, witness };
  controlTraces.push(row);
  return { ...row, after };
}

function describeThrustTrace(thrust) {
  const samples = thrust.series.map(s => `${s.t}:${s.speed}${s.timestop === '1' ? ' timestop' : ''}`
    + `${s.gameMode && s.gameMode !== 'flight' ? ` mode=${s.gameMode}` : ''}${s.modal ? ' modal' : ''}`
    + `${s.active ? ` focus=${s.active}` : ''}${s.focus ? '' : ' unfocused'}${s.visibility === 'visible' ? '' : ` ${s.visibility}`}`
    + `${s.worldHold ? ' world-hold' : ''}${s.target ? ` lock@${s.target}` : ''} f${s.frames ?? '?'}`).join(' | ');
  const events = (thrust.witness?.log ?? []).filter(e => e.kind !== 'longtask' || e.ms >= 200)
    .map(e => `${e.at ?? e.t}:${e.kind}${e.code ? ` ${e.code}${e.repeat ? ' repeat' : ''}` : ''}${e.target ? ` ${e.target}` : ''}`
      + `${e.ms ? ` ${e.ms}ms` : ''}${e.state ? ` ${e.state}` : ''}`).join(' | ');
  return `${samples}${thrust.repressedAtMs !== null ? ` || W re-pressed at ${thrust.repressedAtMs} ms` : ''}`
    + ` || page: ${events || 'no events'}`;
}

function recordUiObservation(label, state) {
  for (const conflict of findVisibleUiConflicts(state)) journeyEvidence.conflicts.push(`${label}: ${conflict}`);
}

async function measureJourneyThrust(label, before) {
  await page.evaluate(armControlWitness).catch(() => null);
  await page.keyboard.down('KeyW');
  const pressedAtMs = await page.evaluate(() => performance.now()).catch(() => null);
  try {
    return await watchThrust(label, before, pressedAtMs);
  } finally {
    await page.keyboard.up('KeyW').catch(() => {});
  }
}

async function recordSecondEntryFreshness() {
  await page.waitForFunction(() => !document.getElementById('sf-world-hold') && !document.getElementById('sf-focus-pause'),
    null, { timeout: T(3000) }).catch(() => {});
  const state = await page.evaluate(readPlayerJourneyUiState);
  recordUiObservation('swarm-again-reveal', state);
  const verdict = evaluateSecondEntryFreshness(state);
  record('SWARM_AGAIN_FRESH', verdict.pass, verdict.detail);
}

// A kill can deal a hand between the screenshot and Escape. Wait on both
// visible outcomes so the probe still exercises an actual pause after taking it.
async function openPauseInFlight(door) {
  const pause = page.locator('[data-screen="pause"]:visible').first();
  const offer = page.locator('button.pc__card[data-index="0"]:visible').first();
  const swarm = door.startsWith('SWARM');
  const deadline = performance.now() + T(15000);
  const timeout = () => Math.max(1, deadline - performance.now());
  // A press can land on a surface that is still opening (a hand dealt by a kill takes Esc as
  // "later"). Press again if nothing answered in 3 s, and report how many presses it took.
  let escPresses = 0;
  let promptDismissed = false;
  const promptCount = () => page.locator('.sf-prompt:visible').count().catch(() => 0);
  for (let pick = 0; pick <= 8; pick++) {
    if (!swarm || !await offer.isVisible()) {
      const answer = swarm ? pause.or(offer).first() : pause;
      escPresses = 0;
      promptDismissed = false;
      for (;;) {
        const promptsBefore = await promptCount();
        await page.keyboard.press('Escape');
        escPresses++;
        try { await answer.waitFor({ timeout: Math.min(3000, timeout()) }); break; }
        catch (error) {
          if (timeout() <= 1) throw error;
          // An offer with a cancel choice (Madame Kiln's wager) takes Esc as its Pass by design: a first
          // press that visibly closed a prompt is the game answering, not a swallowed key.
          if (escPresses === 1 && promptsBefore > 0 && await promptCount() < promptsBefore) promptDismissed = true;
        }
      }
      if (await pause.isVisible()) break;
    }
    if (pick === 8) throw new Error('Swarm hand still open after eight picks');
    if (!pick && routeOnly && door === 'SWARM') await captureScreen('03b-swarm-hand.png');
    const card = await offer.elementHandle({ timeout: timeout() });
    // The deal may replace the node while Playwright waits for click
    // stability. Route the key to the live hand and observe this one retire.
    if (await card.isVisible() && !await card.getAttribute('data-chosen')) await page.keyboard.press('1');
    await card.waitForElementState('hidden', { timeout: timeout() });
  }
  return { escPresses, promptDismissed };
}

async function exerciseJourneyContextRecovery() {
  stage = 'Swarm graphics context recovery';
  const startedAt = performance.now();
  const start = await page.evaluate(() => {
    const canvas = document.getElementById('gl-canvas');
    const gl = canvas?.getContext?.('webgl2') || canvas?.getContext?.('webgl');
    const extension = gl?.getExtension?.('WEBGL_lose_context');
    if (!canvas || !gl || !extension) {
      return { available: false, reason: !canvas ? 'canvas missing' : !gl ? 'webgl context unavailable' : 'WEBGL_lose_context unavailable' };
    }
    const events = { lost: false, restored: false };
    window.__sfProbeContextLoss = events;
    canvas.addEventListener('webglcontextlost', () => { events.lost = true; }, { once: true });
    canvas.addEventListener('webglcontextrestored', () => { events.restored = true; }, { once: true });
    try {
      extension.loseContext();
      let attempts = 0;
      const restore = () => {
        if (events.restored || attempts >= 5) return;
        attempts++;
        try { extension.restoreContext(); } catch { /* the next tick tries again */ }
        setTimeout(restore, 400);
      };
      setTimeout(restore, 300);
    } catch (error) {
      return { available: false, reason: String(error?.message || error).slice(0, 160) };
    }
    return { available: true };
  });
  let recovered = { lost: false, restored: false, contextLost: true };
  if (start.available) {
    const deadline = performance.now() + T(90000);
    while (performance.now() < deadline) {
      recovered = await page.evaluate(() => {
        const canvas = document.getElementById('gl-canvas');
        const gl = canvas?.getContext?.('webgl2') || canvas?.getContext?.('webgl');
        const events = window.__sfProbeContextLoss ?? {};
        return { lost: events.lost === true, restored: events.restored === true,
          contextLost: gl?.isContextLost?.() === true };
      });
      if (recovered.lost && recovered.restored && recovered.contextLost === false) break;
      await page.waitForTimeout(250);
    }
    if (recovered.restored && recovered.contextLost === false) {
      await page.waitForFunction(() => {
        // WebGL reports restoration before the game releases its modal input lock.
        const hold = document.getElementById('sf-world-hold') || document.getElementById('runtime-reconnecting');
        const screens = document.getElementById('screens');
        const hud = document.getElementById('hud');
        const overlay = document.getElementById('boot-overlay');
        return !hold && Boolean(screens) && screens.getAttribute('aria-hidden') === 'true'
          && Boolean(hud) && hud.getAttribute('aria-hidden') !== 'true'
          && (!overlay || overlay.classList.contains('hidden') || getComputedStyle(overlay).display === 'none');
      }, null, { timeout: T(60000) }).catch(() => {});
    }
  }
  const ui = await page.evaluate(readPlayerJourneyUiState);
  recordUiObservation('swarm-context-recovered', ui);
  const before = await page.evaluate(readFlightState);
  let thrust = null;
  let frame = null;
  const pictureErrors = [];
  if (start.available && recovered.lost && recovered.restored && recovered.contextLost === false && ui.screensHidden) {
    const shot = (name) => capture(name, true).catch((error) => {
      pictureErrors.push(`${name}: ${String(error?.message || error).split('\n')[0]}`);
      return null;
    });
    const first = await shot('08-swarm-recovered-a.png');
    thrust = await measureJourneyThrust('SWARM_GRAPHICS_RECOVERY', before);
    const second = await shot('08-swarm-recovered-b.png');
    if (first && second) {
      try { frame = inspectPlayRouteFrames(first, second); }
      catch (error) { pictureErrors.push(String(error?.message || error).split('\n')[0]); }
    }
  }
  const verdict = evaluateContextRecovery({
    extensionAvailable: start.available, reason: start.reason,
    lost: recovered.lost, restored: recovered.restored, contextLost: recovered.contextLost,
    worldHoldVisible: ui.worldHoldVisible, screensHidden: ui.screensHidden,
    speedBefore: before.speed, speedAfter: thrust?.after?.speed ?? null, thrustOnLine: thrust?.onLine === true,
    frameNonblank: frame?.nonblank === true, frameMoving: frame?.moving === true,
    elapsedMs: Math.round(performance.now() - startedAt), pictureErrors,
  });
  record('SWARM_GRAPHICS_RECOVERY', verdict.pass, verdict.detail);
  await page.evaluate(() => { delete window.__sfProbeContextLoss; }).catch(() => {});
}

// The short player journey's recovery half, after the first Swarm pause sheet is captured:
// resume with Esc, lose and regain focus through the visible plate, then lose and restore the
// graphics context. Ends in live flight so the run can retire normally.
async function runSwarmJourneyRecovery() {
  stage = 'Swarm pause resume';
  let resumedUi = { pauseVisible: true, screensHidden: false };
  const resumeDeadline = performance.now() + T(15000);
  await page.keyboard.press('Escape');
  while (performance.now() < resumeDeadline) {
    resumedUi = await page.evaluate(readPlayerJourneyUiState);
    if (!resumedUi.pauseVisible && resumedUi.screensHidden) break;
    await page.waitForTimeout(150);
  }
  recordUiObservation('swarm-resume', resumedUi);
  const beforeResume = await page.evaluate(readFlightState);
  const resumeThrust = await measureJourneyThrust('SWARM_RESUME', beforeResume);
  const resumeVerdict = evaluateFlightResume({
    pauseVisible: resumedUi.pauseVisible, screensHidden: resumedUi.screensHidden,
    speedBefore: beforeResume.speed, speedAfter: resumeThrust.after.speed, thrustOnLine: resumeThrust.onLine,
  });
  record('SWARM_RESUME', resumeVerdict.pass, resumeVerdict.detail);

  stage = 'Swarm focus change';
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const blurDeadline = performance.now() + T(8000);
  let loss = { plateVisible: false, text: '' };
  while (performance.now() < blurDeadline) {
    loss = await page.evaluate(() => {
      const plate = document.getElementById('sf-focus-pause');
      return { plateVisible: Boolean(plate),
        text: String(plate?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120) };
    });
    if (loss.plateVisible) break;
    await page.waitForTimeout(150);
  }
  const heldBefore = await page.evaluate(readFlightState);
  await page.waitForTimeout(300);
  const heldAfter = await page.evaluate(readFlightState);
  const heldSpeedSteady = Number.isFinite(heldBefore.speed) && heldBefore.speed === heldAfter.speed;
  if (loss.plateVisible) await page.mouse.click(Math.round(viewport.width / 2), Math.round(viewport.height / 2));
  let focusUi = { focusPlateVisible: true, screensHidden: false };
  const clearDeadline = performance.now() + T(10000);
  while (performance.now() < clearDeadline) {
    focusUi = await page.evaluate(readPlayerJourneyUiState);
    if (!focusUi.focusPlateVisible && focusUi.screensHidden) break;
    await page.waitForTimeout(150);
  }
  recordUiObservation('swarm-focus-return', focusUi);
  const beforeFocus = await page.evaluate(readFlightState);
  const focusThrust = await measureJourneyThrust('SWARM_FOCUS', beforeFocus);
  const focusVerdict = evaluateFocusChange({
    plateVisibleOnLoss: loss.plateVisible, plateText: loss.text, heldSpeedSteady,
    plateVisibleAfterInput: focusUi.focusPlateVisible, screensHiddenAfterInput: focusUi.screensHidden,
    speedBefore: beforeFocus.speed, speedAfter: focusThrust.after.speed, thrustOnLine: focusThrust.onLine,
  });
  record('SWARM_FOCUS', focusVerdict.pass, focusVerdict.detail);

  await exerciseJourneyContextRecovery();
}

async function checkFlight(door, beforeFrame, afterFrame, beforeLaunch) {
  await observeFlightOpening(door, beforeLaunch);
  if (door === 'SWARM_AGAIN') await recordSecondEntryFreshness();
  if (matureSwarmCadence || flightFire) await engageFlight();
  const start = await page.evaluate(readFlightState);
  if (door === 'SWARM' || door === 'ADVENTURE') {
    recordUiObservation(door.toLowerCase() + '-reveal', await page.evaluate(readPlayerJourneyUiState));
  }
  if (swarmArena && door === 'SWARM') await recordSwarmArenaFlight(start);
  const wait = cadenceBudgetMs ?? (routeOnly ? 20000 : 3000);
  const frameVariant = sfx && sfx !== 'footage0';
  try {
    if (frameVariant) {
      const receipt = ablation.doors[door] = {};
      receipt.activation = await withPlaywrightDeadline(T(5000), () => new Error('Frame ablation did not respond'),
        () => page.evaluate(setFrameCostAblation, sfx));
      if (receipt.activation.status !== 'active') throw new Error(receipt.activation.reason ?? 'Frame ablation unavailable');
    }
    if (sfx === 'footage0') await checkLiveFootage(`${door}-cadence`);
    let frameLedgerEvidence = null;
    if (frameLedger) {
      frameLedgerEvidence = await withPlaywrightDeadline(T(45000), () => new Error('Frame ledger did not respond'),
        () => runFrameLedger({ page, out: OUT, frames: 12, log: trace })).catch(error => ({
        status: 'unavailable', reason: String(error?.message || error).slice(0, 160),
      }));
      await page.waitForTimeout(T(2000));
      frameLedgerEvidence.frameScaleAt100Wu = await withPlaywrightDeadline(T(3000),
        () => new Error('Frame scale did not respond'), () => page.evaluate(async () => {
          const { frameScaleAt } = await import('/src/render/tabletopPolicy.js');
          return frameScaleAt(window.SF?.state, { width: window.innerWidth, height: window.innerHeight });
        })).catch(() => null);
    }
    if (flightFire) await page.mouse.down({ button: 'left' });
    await captureCadence(door, wait, frameLedgerEvidence);
  } finally {
    if (flightFire) await page.mouse.up({ button: 'left' }).catch(() => {});
    if (frameVariant) {
      const restore = await withPlaywrightDeadline(5000, () => new Error('Frame ablation restoration did not respond'),
        () => page.evaluate(setFrameCostAblation, null)).catch(error => ({
        status: 'unavailable', reason: String(error?.message || error).slice(0, 160),
      }));
      ablation.doors[door].restore = restore;
      record(`${door}_ABLATION_RESTORED`, restore.status === 'restored', restore.reason ?? sfx);
    }
  }
  if (matureSwarmCadence) {
    const cadence = flightCadenceEvidence[door];
    const fixed720 = size => size?.width === 1280 && size.height === 720;
    const fixedProfile = [cadence?.startSettings, cadence?.endSettings].every(settings =>
      settings?.frameCap === 60 && fixed720(settings.worldRaster) && fixed720(settings.drawingBuffer));
    const ordinaryFoundry = cadence?.arenaId === 'helios_core' && cadence.startRound === 1;
    record(`${door}_CADENCE_WINDOW`, cadence?.status === 'captured' && cadence.fixed720Balanced && fixedProfile && ordinaryFoundry,
      `requested ${wait} ms, measured ${cadence?.measuredMs ?? 'unknown'} ms, ${cadence?.status ?? 'unavailable'}`
      + `, ${cadence?.arenaId ?? 'unknown arena'}, rounds ${cadence?.startRound ?? '?'}–${cadence?.endRound ?? '?'}`
      + (cadence?.interruption || cadence?.reason ? `, ${cadence.interruption ?? cadence.reason}` : ''));
    const worker = cadence?.authoritativeWorker;
    record(`${door}_CADENCE_ATTRIBUTION`, cadence?.callbackWork?.count > 0
      && cadence.attributionTruncated?.frames === false && cadence.attributionTruncated?.replies === false
      && worker?.completeStepSamples > 0 && worker.timingWindowTruncated === 0,
      `callback samples=${cadence?.callbackWork?.count ?? 0}, worker samples=${worker?.completeStepSamples ?? 0}`);
  }
  const before = await page.evaluate(readFlightState);
  if (door === 'ADVENTURE' && openingEvidence?.[door]) {
    openingEvidence[door][flightFire ? 'afterFire' : 'beforeFirstInput'] = { simTime: before.time, player: before.player,
      firstPlayer: start.player, firstNeighbours: start.neighbours, neighbours: before.neighbours,
      initialIncident: start.incident, incident: before.incident };
    if (before.incident && !flightFire) trace('Adventure before first input ' + JSON.stringify(before.incident));
  }
  if (noLiveFootage) await checkLiveFootage(door);
  const pictureErrors = [];
  const flightPicture = (name) => capture(name, true).catch((error) => {
    pictureErrors.push(`${name}: ${String(error.message || error).split('\n')[0]}`);
    return null;
  });
  const first = await flightPicture(beforeFrame);
  if (verifyFlightAdapter) {
    const gpu = resolutionEvidence.captures[beforeFrame]?.gpu;
    if (gpu?.software !== false || !/D3D11|Direct3D11/i.test(gpu.renderer ?? '')) {
      throw new Error(door + ' native D3D11 was not confirmed: ' + (gpu?.renderer ?? 'unavailable'));
    }
    record(door + '_CHROMIUM_HARDWARE', true, gpu.renderer);
    // The canonical row the release gate and cost ledgers read is emitted once, on the first door.
    if (door === 'SWARM') record('CHROMIUM_HARDWARE', true, gpu.renderer);
  }
  await page.mouse.move(routeOnly ? (viewport.width / 2 + 8) : 520, routeOnly ? (viewport.height / 2 + 2) : 290);
  if (!sourceRoot) await page.evaluate(armControlWitness).catch(() => null);
  // The picture readback can take several frames. Measure from the actual
  // key press, then keep the acceleration evidence if we hit scenery.
  const burnStart = sourceRoot ? await page.evaluate(readFlightState) : null;
  const burnSamples = [];
  await page.keyboard.down('KeyW');
  const pressedAtMs = await page.evaluate(() => performance.now()).catch(() => null);
  let after;
  let second;
  let thrust = null;
  try {
    if (sourceRoot) {
      const startMs = performance.now();
      for (const offset of [400, 900, 1600]) {
        await page.waitForTimeout(T(Math.max(0, startMs + offset - performance.now())));
        after = await page.evaluate(readFlightState);
        const move = burnStart.player && after.player
          ? Math.hypot(after.player.x - burnStart.player.x, after.player.z - burnStart.player.z) : null;
        burnSamples.push({ ms: Math.round(after.wallAtMs - burnStart.wallAtMs), move, speed: after.player?.speed });
      }
      controlTraces.push({ door, before: burnStart.control, beforeSpeed: burnStart.player?.speed, burnSamples, after: after.control });
    } else {
      thrust = await watchThrust(door, before, pressedAtMs);
      after = thrust.after;
    }
    if (door === 'ADVENTURE' && openingEvidence?.[door]) {
      openingEvidence[door][flightFire ? 'afterFireBurn' : 'firstBurn'] = { simTime: after.time, player: after.player, neighbours: after.neighbours };
    }
    second = await flightPicture(afterFrame);
  } finally {
    await page.keyboard.up('KeyW').catch(() => {});
  }
  // Keep the two canvas comparisons free of HUD animation. Preserve the actual
  // pilot view separately after releasing thrust, outside the timed sample.
  if (routeOnly && process.env.SPACEFACE_ROUTE_HUD === '1') {
    await captureScreen(afterFrame.replace('.png', '-hud.png'));
  }
  const image = first && second ? inspectPlayRouteFrames(first, second) : null;
  record(`${door}_FLIGHT`, Boolean(image?.nonblank && image?.moving), image
    ? `${image.texturedBefore}/${image.texturedAfter} textured tiles, ${(image.changedFraction * 100).toFixed(1)}% canvas change`
    : pictureErrors.join(' | '));
  if (sourceRoot) {
    const simSeconds = start.time !== null && before.time !== null ? before.time - start.time : null;
    const wallSeconds = (before.wallAtMs - start.wallAtMs) / 1000;
    const pace = simSeconds !== null && wallSeconds > 0 ? simSeconds / wallSeconds : null;
    record(`${door}_WORLD`, Boolean(before.player) && before.bodies > 0,
      `player=${Boolean(before.player)}, bodies=${before.bodies}`);
    record(`${door}_SIM`, pace !== null && pace >= (routeOnly ? 0.75 : 1 / 3),
      `advanced ${simSeconds?.toFixed(2) ?? 'unknown'} sim seconds in ${wallSeconds.toFixed(2)} wall seconds (${pace?.toFixed(3) ?? 'unknown'}×)`);
    const response = burnSamples.find(s => s.move > 1 && s.speed > burnStart.player.speed + 0.5);
    record(`${door}_THRUST`, Boolean(response && after.player),
      `speed ${burnStart.player?.speed.toFixed(1)} → ${burnSamples.map(s => s.speed?.toFixed(1)).join(' → ')}, `
      + (response ? `moved ${response.move.toFixed(2)} by ${response.ms} ms` : 'no acceleration with displacement'));
  } else {
    const pass = Number.isFinite(before.speed) && thrust.onLine;
    const frames = thrust.series.at(-1)?.frames;
    record(`${door}_THRUST`, pass, `HUD speed ${before.speed} → ${after.speed} ${thrust.passedAtMs !== null
      ? `${thrust.passedAtMs} ms into W` : `still under ${THRUST_PASS_SPEED} after ${thrust.lastAtMs} ms of W`}`
      + `${Number.isFinite(frames) ? `, ${frames} frames` : ''}`
      + ` (line: ${THRUST_PASS_SPEED} within ${THRUST_PASS_MS} ms or ${THRUST_PASS_FRAMES} frames), nose ${before.nose} → ${after.nose}`);
    if (!pass) trace(`${door}_THRUST trace: ${describeThrustTrace(thrust)}`);
  }
  // A kill can deal a hand between the screenshot and Escape. Wait on both
  // visible outcomes so the probe still exercises an actual pause after taking it.
  const { escPresses, promptDismissed } = await openPauseInFlight(door);
  record(`${door}_CONTROL`, escPresses === 1 || (escPresses === 2 && promptDismissed),
    `Esc pause opened in flight after ${escPresses} press${escPresses === 1 ? '' : 'es'}${promptDismissed ? ' (the first closed an offer on screen, as its Pass)' : ''}`);
}

async function retireSwarm(fromConfirmation = false) {
  // Keyboard activation, as a pad or keyboard pilot does it: the pause rail can still be easing in,
  // which a pointer click reads as an unstable target for the whole timeout.
  if (!fromConfirmation) await page.getByRole('button', { name: 'End run', exact: true }).press('Enter', { timeout: T(15000) });
  // Use the real focused hold. Release is part of the gesture: on a slow
  // frame the key-up edge can be the first chance to settle elapsed time.
  const retire = page.getByRole('button', { name: /\bRetire run$/ });
  await retire.waitFor({ timeout: T(15000) });
  // A player reads the dialog before holding it. Wait for it to arrive and take focus.
  await page.waitForFunction(() => Boolean(document.activeElement?.closest('.sf-confirm')), null,
    { timeout: T(15000) }).then(consumePageConditionValue);
  await settleScreen();
  // What the page saw of the hold, so a miss names its cause (focus moved, keys elsewhere).
  await page.evaluate(() => {
    const log = window.__sfProbeHold = [];
    const t0 = performance.now();
    const name = (el) => (el && el !== document.body ? `${el.tagName} ${(el.textContent || '').trim().slice(0, 20)}` : 'body');
    for (const type of ['focusin', 'focusout', 'keydown', 'keyup']) {
      document.addEventListener(type, (event) => {
        if (log.length < 60) log.push(`${Math.round(performance.now() - t0)} ${type} ${name(event.target)}`);
      }, true);
    }
  });
  const hold = () => retire.press('Space', { delay: DESTRUCTIVE_HOLD_MS + 240, timeout: T(15000) });
  await hold();
  try {
    await retire.waitFor({ state: 'hidden', timeout: T(5000) });
  } catch (_) {
    const log = await page.evaluate(() => window.__sfProbeHold || []).catch(() => []);
    record('SWARM_RETIRE_HOLD', false, `the first keyboard hold did not end the run: ${log.join(' | ')}`);
    await hold();
    await retire.waitFor({ state: 'hidden', timeout: T(5000) });
  }
  await page.locator('button[data-action="again"]:visible').first().waitFor({ timeout: T(90000) });
}

// Measure API calls, not the net change in renderer.info.programs or driver compiler cache misses.
function installAgainWebGlCounters() {
  const gl = window.SF?.registry?.get?.('render')?.renderer?.getContext?.();
  const originals = [];
  try {
    if (!gl) throw new Error('No page WebGL renderer');
    for (const method of ['createProgram', 'compileShader']) {
      let owner = Object.getPrototypeOf(gl);
      while (owner && !Object.hasOwn(owner, method)) owner = Object.getPrototypeOf(owner);
      const descriptor = owner && Object.getOwnPropertyDescriptor(owner, method);
      if (typeof descriptor?.value !== 'function' || gl[method] !== descriptor.value) {
        throw new Error(`Cannot observe WebGL ${method}`);
      }
      const value = function (...args) {
        const evidence = window.__SF_SWARM_AGAIN_WITNESS__?.evidence;
        if (evidence?.gpuWork?.status === 'observed' && evidence.clickAtMs !== null && !evidence.control) {
          evidence.gpuWork[`${method}Calls`]++;
        }
        return Reflect.apply(descriptor.value, this, args);
      };
      Object.defineProperty(owner, method, { ...descriptor, value });
      originals.push({ owner, method, descriptor, value });
    }
    window.__SF_SWARM_AGAIN_GPU_COUNTERS__ = originals;
    return { status: 'observed', scope: 'page WebGL API calls', createProgramCalls: 0, compileShaderCalls: 0 };
  } catch (error) {
    for (const { owner, method, descriptor } of originals.reverse()) Object.defineProperty(owner, method, descriptor);
    return { status: 'unavailable', reason: String(error?.message || error).slice(0, 160) };
  }
}

async function observeAgainNetwork() {
  const scope = 'page CDP HTTP(S) request starts, including possible cache hits';
  let session;
  try {
    session = await withPlaywrightDeadline(T(3000), () => new Error('Again network observer did not attach'),
      () => page.context().newCDPSession(page));
    const work = { session, scope, starts: null };
    session.on('Network.requestWillBeSent', event => {
      const url = event.request?.url;
      if (!work.starts || !/^https?:\/\//i.test(url ?? '')) return;
      work.starts.push({ atMs: event.wallTime * 1000, asset: /^https?:\/\/[^/]+\/assets\//i.test(url) });
    });
    await withPlaywrightDeadline(T(3000), () => new Error('Again network observer did not enable'),
      () => session.send('Network.enable'));
    return work;
  } catch (error) {
    if (session) void session.detach().catch(() => {});
    return { scope, reason: String(error?.message || error).slice(0, 160) };
  }
}

async function finishAgainNetwork(work, evidence) {
  const unavailable = reason => ({ status: 'unavailable', scope: work.scope, reason });
  if (!work.session) return unavailable(work.reason);
  try {
    const start = evidence?.timeOriginMs + evidence?.clickAtMs;
    const end = evidence?.timeOriginMs + evidence?.control?.atMs;
    if (!Number.isFinite(evidence?.clickAtMs) || !Number.isFinite(end)) return unavailable('No complete Again interval');
    await withPlaywrightDeadline(2000, () => new Error('Again network observer did not drain'),
      () => work.session.send('Runtime.evaluate', { expression: 'void 0' }));
    if (work.starts.some(request => !Number.isFinite(request.atMs))) return unavailable('CDP request lacked wall time');
    const starts = work.starts.filter(request => request.atMs >= start && request.atMs <= end);
    return { status: 'observed', scope: work.scope, requestStarts: starts.length,
      assetRequestStarts: starts.filter(request => request.asset).length };
  } catch (error) {
    return unavailable(String(error?.message || error).slice(0, 160));
  } finally {
    work.starts = null;
  }
}

function armSwarmControl(input, readFoundryProjection) {
  const { route, gpuWork, foundryLandmarks, tracePads } = typeof input === 'string' ? { route: input } : input;
  const again = route === 'again';
  const witnessName = again ? '__SF_SWARM_AGAIN_WITNESS__' : '__SF_SWARM_LAUNCH_WITNESS__';
  if (window.__SF_WORLD_DRAW_WITNESS__ || window[witnessName]) return 'draw-witness-in-use';
  const previousRun = window.SF?.state?.run?.retireToken ?? null;
  if (again && !Number.isSafeInteger(previousRun)) return 'retired-run-token-unavailable';
  const evidence = { status: 'armed', previousRun, timeOriginMs: performance.timeOrigin,
    clickAtMs: null, reveal: null, input: null, control: null };
  const traceOwner = again && tracePads ? window.SF?.registry?.get?.('render') : null;
  const readSeal = traceOwner?._openingFirstPictureUpgradePromisesSteps;
  if (again && tracePads && (typeof readSeal !== 'function' || window.__SF_AGAIN_PAD_TRACE__)) {
    return 'pad-trace-unavailable';
  }
  const padTrace = traceOwner ? { jobs: [], sealWalks: [], dropped: 0 } : null;
  const notePad = row => {
    if (evidence.clickAtMs === null || window.__SF_AGAIN_PAD_TRACE__ !== notePad) return;
    if (padTrace.jobs.length >= 96) { padTrace.dropped++; return; }
    padTrace.jobs.push({ ...row, atMs: performance.now() });
  };
  function* observeSeal(...args) {
    const pending = yield* readSeal.apply(this, args);
    if (evidence.clickAtMs !== null) {
      const state = window.SF?.state;
      const rows = (this._openingFirstPicturePendingEvidence || []).map(row => {
        const data = state?.entities?.get(row.entityId)?.data;
        return { ...row, padId: data?.swarmFloorPad?.padId ?? null,
          padKind: data?.swarmFloorPad?.kind ?? null, file: data?.packagedPropFile ?? null };
      });
      padTrace.sealWalks.push({ atMs: performance.now(), pending: rows });
    }
    return pending;
  }
  if (padTrace) {
    evidence.padAdmissionTrace = padTrace;
    window.__SF_AGAIN_PAD_TRACE__ = notePad;
    traceOwner._openingFirstPictureUpgradePromisesSteps = observeSeal;
  }
  if (gpuWork) evidence.gpuWork = gpuWork.status === 'observed' && !window.__SF_SWARM_AGAIN_GPU_COUNTERS__
    ? { status: 'unavailable', reason: 'Page WebGL counters lost their document' }
    : gpuWork;
  let baseline;
  const noteClick = event => {
    if (!event.isTrusted || evidence.clickAtMs !== null) return;
    if (again) {
      if (!event.target?.closest?.('.sf-runover [data-action="again"]')) return;
    } else {
      const button = event.target?.closest?.('button, [role="button"]');
      const name = (button?.getAttribute('aria-label') || button?.textContent || '').trim().replace(/\s+/g, ' ');
      const isDoor = Boolean(event.target?.closest?.('[data-screen="mainMenu"] [data-action="swarm"]'));
      if (name !== 'Launch round 1' && !isDoor) return;
    }
    evidence.clickAtMs = event.timeStamp;
  };
  const noteThrust = event => {
    if (!event.isTrusted || event.repeat || event.code !== 'KeyW' || !evidence.reveal || evidence.input) return;
    evidence.input = { atMs: event.timeStamp, worldFrame: baseline.worldFrame };
  };
  const close = () => {
    document.removeEventListener('click', noteClick, true);
    document.removeEventListener('keydown', noteThrust, true);
    if (window.__SF_WORLD_DRAW_WITNESS__ === observeDraw) delete window.__SF_WORLD_DRAW_WITNESS__;
    if (window.__SF_AGAIN_PAD_TRACE__ === notePad) delete window.__SF_AGAIN_PAD_TRACE__;
    if (traceOwner?._openingFirstPictureUpgradePromisesSteps === observeSeal) {
      traceOwner._openingFirstPictureUpgradePromisesSteps = readSeal;
    }
  };
  function observeDraw(render) {
    try {
      if (evidence.clickAtMs === null || evidence.control) return;
      const game = window.SF;
      const state = game?.state;
      const run = state?.run;
      if (state?.render !== render || state.mode !== 'flight' || !(state.timeScale > 0)
        || run?.ruleset !== 'swarm' || run.phase !== 'active' || run.wave !== 1
        || !Number.isSafeInteger(run.retireToken) || run.retireToken === previousRun
        || !Number.isFinite(render.loadSession?.paint?.firstPlayableFrameAt) || render.loadSession?.paint?.firstPlayableFrameAt < evidence.clickAtMs
        || !Number.isSafeInteger(render.worldSubmittedFrames) || render.loadSession?.veil?.holdsSim === true
        || render.contextRecovery?.pending || render.contextRecovery?.simPaused || state.ui?.screenStack?.length
        || document.visibilityState !== 'visible' || document.getElementById('sf-world-hold')
        || document.getElementById('sf-focus-pause')) return;
      const veil = document.getElementById('boot-overlay');
      if (veil && !veil.classList.contains('hidden') && window.getComputedStyle(veil).display !== 'none') return;
      if (document.getElementById('screens')?.getAttribute('aria-hidden') !== 'true') return;
      const player = state.entities.get(state.playerId);
      const owner = game.registry?.get?.('render');
      const mesh = owner?._meshes?.get(state.playerId) ?? player?.mesh;
      const matrix = mesh?.matrixWorld?.elements;
      if (!player?.alive || !mesh?.visible || !mesh.parent || !Number.isFinite(matrix?.[12]) || !Number.isFinite(matrix[14])) return;
      const generation = player.occupantGeneration;
      const meshGeneration = mesh.userData?.presentationOccupantGeneration;
      if (!Number.isSafeInteger(generation) || (meshGeneration != null && meshGeneration !== generation)) return;
      const admission = render.admissionRunGeneration;
      const atMs = performance.now();
      const worldFrame = render.worldSubmittedFrames;
      const origin = owner?._frameMembrane?.origin ?? state.world?.frameOrigin;
      const x = matrix[12] + (origin?.x ?? 0);
      const z = matrix[14] + (origin?.z ?? 0);
      const speed = Math.hypot(player.vel?.x ?? 0, player.vel?.z ?? 0);
      if (!evidence.reveal) {
        evidence.reveal = { atMs, worldFrame, token: run.retireToken, id: player.id, generation, admission,
          firstPlayableFrameAtMs: render.loadSession?.paint?.firstPlayableFrameAt };
        if (foundryLandmarks) {
          // Capture the establishing camera on this submitted frame. The trusted
          // movement used by the separate control witness dismisses that camera.
          try {
            evidence.foundryFirstScreen = { ...readFoundryProjection(foundryLandmarks), worldFrame };
          } catch (error) {
            evidence.foundryFirstScreen = { error: String(error?.message || error).slice(0, 160), worldFrame };
          }
        }
      }
      if (evidence.reveal.token !== run.retireToken || evidence.reveal.id !== player.id
        || evidence.reveal.generation !== generation || evidence.reveal.admission !== admission) return;
      if (!evidence.input) {
        baseline = { worldFrame, x, z, speed };
        return;
      }
      if (atMs < evidence.input.atMs || worldFrame <= evidence.input.worldFrame
        || Math.max(state.input?.moveZ || 0, state.input?.throttle || 0) <= 0.05) return;
      const movedWu = Math.hypot(x - baseline.x, z - baseline.z);
      if (movedWu < 0.1 || speed <= baseline.speed + 0.1) return;
      evidence.control = { atMs, worldFrame, movedWu, speed };
      evidence.status = 'submitted';
      close();
    } catch (error) {
      evidence.status = 'observer-error';
      evidence.error = String(error.message || error).slice(0, 160);
      close();
    }
  }
  window[witnessName] = { evidence, close };
  window.__SF_WORLD_DRAW_WITNESS__ = observeDraw;
  document.addEventListener('click', noteClick, true);
  document.addEventListener('keydown', noteThrust, true);
  return 'armed';
}

let swarmAgainEvidence;
async function thrustAfterSwarmReveal(witnessName, revealTimeoutMs) {
  const revealed = await page.waitForFunction((key) => {
    const evidence = window[key]?.evidence;
    return evidence?.status === 'observer-error' ? 'observer-error' : Boolean(evidence?.reveal);
  }, witnessName, { timeout: T(revealTimeoutMs) }).then(consumePageConditionValue);
  if (revealed !== true) throw new Error('Swarm reveal observer failed');
  await page.keyboard.down('KeyW');
  await page.waitForFunction((key) => {
    const status = window[key]?.evidence.status;
    return status === 'submitted' || status === 'observer-error';
  }, witnessName, { timeout: T(5000) });
}

async function finishSwarmControl(witnessName) {
  await page.keyboard.up('KeyW').catch(() => {});
  return withPlaywrightDeadline(2000, () => new Error('Swarm control evidence did not respond'),
    () => page.evaluate((key) => {
      const witness = window[key];
      witness?.close();
      delete window[key];
      const evidence = witness?.evidence;
      if (!evidence) return null;
      if (evidence.gpuWork?.status === 'observed') {
        const gl = window.SF?.registry?.get?.('render')?.renderer?.getContext?.();
        const counters = window.__SF_SWARM_AGAIN_GPU_COUNTERS__;
        if (!counters?.every(({ method, value }) => gl?.[method] === value)) {
          evidence.gpuWork = { status: 'unavailable', reason: 'Page WebGL counter binding changed' };
        }
      }
      const render = window.SF?.state?.render;
      const currentCost = cost => Number.isFinite(evidence.clickAtMs) && Number.isFinite(cost?.at)
        && cost.at >= evidence.clickAtMs ? cost : null;
      return { ...evidence, veilLiftCost: currentCost(render?.loadSession?.veil.liftCost),
        veilHideCost: currentCost(render?.loadSession?.veil.hideCost),
        sessionRecookTrace: globalThis.__SF_SESSION_RECOOK_TRACE__ ?? render?.sessionRecookTrace ?? null,
        foundryFlightReserve: render?.foundryFlightReserve ? {
          target: render.foundryFlightReserve.target,
          staged: render.foundryFlightReserve.staged,
          missing: render.foundryFlightReserve.missing,
          bound: render.foundryFlightReserve.bound,
          reused: render.foundryFlightReserve.reused,
        } : null };
    }, witnessName)).catch(error => ({ status: 'unavailable', reason: String(error.message || error).slice(0, 160) }));
}

async function checkSwarmAgain(attempt, gpuWork, network) {
  const witnessName = '__SF_SWARM_AGAIN_WITNESS__';
  const armed = await page.evaluate(armSwarmControl, { route: 'again', gpuWork, tracePads: againPadTrace });
  if (armed !== 'armed') {
    attempt.evidence = { status: 'unavailable', reason: armed };
    throw new Error(`Again witness could not arm (${armed})`);
  }
  if (network.session) network.starts = [];
  let controlError;
  try {
    await page.locator('button[data-action="again"]:visible').first().click({ timeout: T(15000) });
    await thrustAfterSwarmReveal(witnessName, 30000);
  } catch (error) {
    controlError = error;
  } finally {
    attempt.evidence = await finishSwarmControl(witnessName) ?? { status: 'unavailable', reason: 'Again witness missing' };
  }
  const { evidence } = attempt;
  evidence.networkWork = await finishAgainNetwork(network, evidence);
  if (evidence.status !== 'submitted') {
    evidence.reason ??= evidence.error ?? String(controlError?.message || 'Again did not reach submitted thrust').slice(0, 160);
    evidence.gpuWork = { status: 'unavailable', reason: 'No complete Again interval' };
    throw new Error(evidence.reason);
  }
  evidence.targetMs = 3000;
  evidence.againToRevealMs = evidence.reveal.atMs - evidence.clickAtMs;
  evidence.revealToInputDispatchMs = evidence.input.atMs - evidence.reveal.atMs;
  evidence.inputToMotionSubmitMs = evidence.control.atMs - evidence.input.atMs;
  evidence.againToFirstControlMs = evidence.control.atMs - evidence.clickAtMs;
  record('SWARM_AGAIN_TO_CONTROL', evidence.againToFirstControlMs <= evidence.targetMs,
    `${swarmAgainSoak ? `cycle ${attempt.cycle}: ` : ''}${Math.round(evidence.againToFirstControlMs)} ms to submitted thrust (target ${evidence.targetMs} ms)`);
}

async function readAgainOpening(attempt) {
  const evidence = attempt.evidence;
  if (!openingEvidence || !Number.isFinite(evidence?.clickAtMs)) return;
  const beforeLaunch = { atMs: evidence.clickAtMs, timeOriginMs: evidence.timeOriginMs };
  openingEvidence.SWARM_AGAIN = await withPlaywrightDeadline(2000, () => new Error('Again opening evidence did not respond'),
    () => page.evaluate(readPlayerBuildOpening, { beforeLaunch, includeLongWork: true }))
    .catch(error => ({ error: String(error.message || error).slice(0, 160) }));
  if (swarmAgainSoak) attempt.opening = openingEvidence.SWARM_AGAIN;
}

async function recoverAgainRoute() {
  if (!page || page.isClosed()) return null;
  try {
    return await page.waitForFunction(() => {
      const state = window.SF?.state;
      if (state?.run?.ruleset !== 'swarm' || state.mode === 'loading') return false;
      const visible = button => !button.disabled && button.getClientRects().length
        && getComputedStyle(button).visibility !== 'hidden';
      const again = document.querySelector('.sf-runover button[data-action="again"]');
      if (again && visible(again)) return 'run-over';
      if (state.run.phase !== 'active' || state.render?.loadSession?.veil?.holdsSim
        || state.render?.contextRecovery?.pending || document.getElementById('sf-world-hold')) return false;
      const actionName = button => (button.getAttribute('aria-label') || button.textContent).trim();
      const confirm = document.querySelector('.sf-confirm button.sf-confirm__ok');
      if (confirm && visible(confirm) && /\bRetire run$/.test(actionName(confirm))) return 'confirmation';
      const buttons = [...document.querySelectorAll('#screens button')];
      if (buttons.some(button => visible(button) && actionName(button) === 'End run')) return 'pause';
      return state.mode === 'flight' && document.visibilityState === 'visible'
        && !state.ui?.screenStack?.length && !document.getElementById('sf-focus-pause') ? 'flight' : false;
    }, null, { timeout: T(5000) }).then(consumePageConditionValue);
  } catch (_) {
    return null;
  }
}

// A player bundle has no debug hook, so Again is checked the way a player meets it: fly, pause,
// retire to the Run over plate, press Again, and the next run must fly (HUD speed reaches 20 within 3 s of W).
async function runPlayerAgainCycles(beforeLaunch) {
  await checkFlight('SWARM', '02-swarm-flight-a.png', '03-swarm-flight-b.png', beforeLaunch);
  for (let cycle = 1; cycle <= againCycles; cycle++) {
    stage = `Swarm retire (cycle ${cycle})`;
    await retireSwarm();
    record('SWARM_RUN_OVER', true, `cycle ${cycle}: retiring the run reaches the Run over plate with Again`);
    stage = `Swarm Again (cycle ${cycle})`;
    const beforeAgain = await observeBeforeLaunch();
    await page.locator('button[data-action="again"]:visible').first().click({ timeout: T(15000) });
    const n = String(cycle).padStart(2, '0');
    await checkFlight('SWARM_AGAIN', `04c-again-${n}-a.png`, `04d-again-${n}-b.png`, beforeAgain);
  }
}

// The hangar route beside Again: retire to the Run over plate, take Menu, open the Swarm door and
// launch round 1. It tears the run down through the title, so it is the reference Again must match.
async function runPlayerMenuCycles(beforeLaunch) {
  await checkFlight('SWARM', '02-swarm-flight-a.png', '03-swarm-flight-b.png', beforeLaunch);
  for (let cycle = 1; cycle <= menuCycles; cycle++) {
    stage = `Swarm retire (menu cycle ${cycle})`;
    await retireSwarm();
    record('SWARM_RUN_OVER', true, `menu cycle ${cycle}: retiring the run reaches the Run over plate`);
    stage = `Swarm from the menu (cycle ${cycle})`;
    await page.locator('.sf-runover button[data-action="menu"]:visible').first().click({ timeout: T(15000) });
    await pressTitleAction(page, 'swarm', { timeout: T(30000) });
    const launchButton = page.getByRole('button', { name: 'Launch round 1', exact: true });
    await launchButton.waitFor({ state: 'visible', timeout: T(30000) });
    const beforeMenuLaunch = await observeBeforeLaunch();
    await launchButton.click({ timeout: T(30000) });
    const n = String(cycle).padStart(2, '0');
    await checkFlight('SWARM_MENU', `04e-menu-${n}-a.png`, `04f-menu-${n}-b.png`, beforeMenuLaunch);
  }
}

async function runSwarmAgainCycles() {
  const gpuWork = await withPlaywrightDeadline(T(2000), () => new Error('Again WebGL counters did not respond'),
    () => page.evaluate(installAgainWebGlCounters))
    .catch(error => ({ status: 'unavailable', reason: String(error.message || error).slice(0, 160) }));
  const network = await observeAgainNetwork();
  let route = 'flight';
  for (let cycle = 1; cycle <= againCycles; cycle++) {
    const attempt = { cycle, evidence: null, durationMs: null, capture: null };
    swarmAgainSoak?.runs.push(attempt);
    const started = performance.now();
    try {
      stage = 'Swarm retire';
      if (route === 'flight' && againFlySeconds > 0) {
        // A restart after real flight (waves, spawned enemies, pooled meshes) is the route that
        // failed on the VM; a retire straight from the opening never exercised it.
        await page.keyboard.down('w');
        await page.waitForTimeout(againFlySeconds * 1000);
        await page.keyboard.up('w');
      }
      if (route === 'flight') {
        // Same rule as the flight check: a press can land while a tip or the round card is still
        // taking input, so press again when the pause has not answered in 3 s.
        const endRun = page.getByRole('button', { name: 'End run', exact: true });
        const deadline = performance.now() + T(15000);
        for (;;) {
          await page.keyboard.press('Escape');
          try { await endRun.waitFor({ timeout: Math.max(1, Math.min(3000, deadline - performance.now())) }); break; }
          catch (error) { if (performance.now() >= deadline) throw error; }
        }
      }
      if (route !== 'run-over') await retireSwarm(route === 'confirmation');
      record('SWARM_RUN_OVER', true, 'retiring the run reaches the Run over plate with Again');
      stage = 'Swarm Again to control';
      await checkSwarmAgain(attempt, gpuWork, network);
    } catch (error) {
      attempt.error = `${stage}: ${String(error.message || error).split('\n')[0]}`;
      attempt.startFailure = await page.evaluate(() => {
        const r = window.SF?.state?.render;
        const cut = (v) => (v == null ? null : JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'string' ? x.slice(0, 200) : x))));
        return cut({ mode: window.SF?.state?.mode, planFailure: r?.openingFirstPicturePlanFailure,
          captureFailure: r?.openingPlanCaptureFailure, sectorFailure: r?.openingCurrentSectorFailure,
          phase: r?.loadSession?.picture?.phase,
          failurePane: document.querySelector('[data-startup-failure]')?.getAttribute('data-startup-diagnostic') ?? null });
      }).catch(() => null);
      if (!swarmAgainSoak) throw error;
      attempt.evidence ??= { status: 'unavailable', reason: attempt.error };
      record('SWARM_AGAIN_CYCLE', false, `cycle ${cycle}: ${attempt.error}`);
    } finally {
      attempt.durationMs = Math.round(performance.now() - started);
      if (cycle === 1) {
        swarmAgainEvidence = attempt.evidence;
        await readAgainOpening(attempt);
      }
    }

    const name = swarmAgainSoak ? `04c-again-controlled-${String(cycle).padStart(2, '0')}.png`
      : '04c-again-controlled.png';
    try {
      await captureScreen(name);
      attempt.capture = name;
    } catch (error) {
      if (!swarmAgainSoak) throw error;
      const message = `capture: ${String(error.message || error).split('\n')[0]}`;
      attempt.error = attempt.error ? `${attempt.error}. ${message}` : message;
      record('SCREEN_CAPTURE', false, `cycle ${cycle}: ${message}`);
    }
    if (swarmAgainSoak) { await refreshLoadTimedOutStages(); writeReport(false); }
    if (cycle < againCycles) {
      route = await recoverAgainRoute();
      if (!route) {
        record('SWARM_AGAIN_ROUTE', false, `could not resume the ordinary route after cycle ${cycle}`);
        await refreshLoadTimedOutStages();
        writeReport(false);
        break;
      }
    }
  }
  if (network.session) void network.session.detach().catch(() => {});
}

async function checkSwarmColdLaunch(launch, beforeLaunch, captureReveal) {
  const witnessName = '__SF_SWARM_LAUNCH_WITNESS__';
  const foundryLandmarks = !swarmArena && !smallViewport ? foundryFirstScreenLandmarks() : null;
  const armed = foundryLandmarks
    ? await page.evaluate(`(${armSwarmControl})(${JSON.stringify({ route: 'launch', foundryLandmarks })}, (${readFoundryFirstScreenProjection}))`)
    : await page.evaluate(armSwarmControl, 'launch');
  let controlError = armed === 'armed' ? null : armed;
  let domRevealObserved = false;
  try {
    await launch();
    trace('Swarm launch submitted');
    await observeFlightOpening('SWARM', beforeLaunch, async () => {
      domRevealObserved = true;
      if (armed === 'armed') {
        try { await thrustAfterSwarmReveal(witnessName, 6000); }
        catch (error) { controlError = String(error?.message || error).slice(0, 160); }
        finally { swarmLaunchEvidence = await finishSwarmControl(witnessName); }
      }
      await captureReveal(foundryLandmarks ? (swarmLaunchEvidence?.foundryFirstScreen ?? {
        error: 'Foundry projection was not observed on the first uncovered world submission',
      }) : undefined);
    });
  } finally {
    if (armed === 'armed' && !domRevealObserved) swarmLaunchEvidence = await finishSwarmControl(witnessName);
    const evidence = swarmLaunchEvidence ??= { status: 'unavailable' };
    evidence.domRevealObserved = domRevealObserved;
    if (evidence.reveal) evidence.launchToRevealMs = evidence.reveal.atMs - evidence.clickAtMs;
    if (evidence.status === 'submitted') {
      evidence.revealToInputDispatchMs = evidence.input.atMs - evidence.reveal.atMs;
      evidence.inputToMotionSubmitMs = evidence.control.atMs - evidence.input.atMs;
      evidence.launchToFirstControlMs = evidence.control.atMs - evidence.clickAtMs;
      record('SWARM_LAUNCH_TO_CONTROL', true, `${Math.round(evidence.launchToFirstControlMs)} ms to submitted thrust`);
    } else {
      if (evidence.status === 'armed' || evidence.status === 'unavailable') {
        evidence.status = evidence.reveal || domRevealObserved ? 'reveal-only' : 'unavailable';
      }
      evidence.reason ??= evidence.error ?? controlError ?? 'No submitted thrust observed';
      record('SWARM_LAUNCH_TO_CONTROL', false, evidence.reason);
    }
  }
}

async function dwellBefore(button, dwellMs, field, readyAt) {
  if (dwellMs === 0) {
    await button.waitFor({ state: 'visible', timeout: T(30000) });
    launchDwell[field] = readyAt == null ? 0 : Math.round(performance.now() - readyAt);
    return;
  }
  await button.click({ trial: true, timeout: T(30000) });
  const started = readyAt ?? performance.now();
  const remaining = Math.ceil(dwellMs - (performance.now() - started));
  if (remaining > 0) {
    if (T(remaining) < remaining) throw new Error(`${field} exceeds the remaining play-route budget`);
    await page.waitForTimeout(remaining);
  }
  launchDwell[field] = Math.round(performance.now() - started);
}

let releaseHost;
async function startBrowserServer() {
  const port = requestedPort ?? await findFreePort(8377);
  const url = `http://127.0.0.1:${port}/`;
  trace(`player server -> ${url} (root ${path.relative(ROOT, webRoot) || '.'})`);
  server = spawn(process.execPath, ['server.js', String(port)], {
    cwd: releaseHost.hostRoot,
    env: { ...process.env, NODE_ENV: 'production', SPACEFACE_WEB_ROOT: webRoot,
      SPACEFACE_PLAYER_HOST_DIGEST: releaseHost.hostDigest || '',
      ...(baselineSource ? { SPACEFACE_PROBE_SOURCE_OVERLAY: '1', SPACEFACE_BASELINE_SOURCE_MANIFEST: baselineSource } : {}),
      SPACEFACE_PLAYER_STORE_DIR: '', SPACEFACE_USER_CONTENT_DIR: '' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  server.stderr.on('data', chunk => { serverLog = (serverLog + chunk).slice(-4000); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Player server did not report ready')), T(10000));
    const stop = (error) => { clearTimeout(timer); error ? reject(error) : resolve(); };
    server.once('error', stop);
    server.once('exit', code => stop(new Error(`Player server exited with code ${code}`)));
    let output = '';
    server.stdout.on('data', chunk => {
      output = (output + chunk).slice(-2000);
      if (output.includes(url)) stop();
    });
  });
  return url;
}

try {
  if (!existsSync(path.join(webRoot, 'index.html'))) throw new Error(`Missing index.html under ${webRoot}`);
  if (values['host-commit']) {
    const { stagedProbeHost } = await import('./lib/desktopReleaseHost.mjs');
    releaseHost = await stagedProbeHost(ROOT, webRoot, values['host-commit']);
  } else {
    const { explicitReleasePair } = await import('./release-rollback.mjs');
    releaseHost = await explicitReleasePair(ROOT, webRoot);
  }
  if (releaseHost.legacy) trace('Legacy web-only release. Using the checkout host for this check.');
  const pw = await loadPlaywright({ disposableScratch: true });
  let url;
  if (useElectron) {
    if (!pw._electron) throw new Error('This Playwright installation cannot drive Electron');
    electronLaunch = createIsolatedElectronLaunch({
      root: releaseHost.hostRoot,
      taskId: `play-route-${label}`,
      port: requestedPort ?? 0,
      timeout: T(60000),
      baseEnv: {
        ...process.env,
        ...isolatedEvidencePlayerWebRootEnv(webRoot),
        SPACEFACE_PLAYER_HOST_DIGEST: releaseHost.hostDigest || '',
        ...(releaseHost.hostDigest && { SPACEFACE_BUILD_HASH: releaseHost.sourceCommit ?? values['host-commit'] }),
        NODE_ENV: 'production',
        SPACEFACE_BASELINE_SOURCE_MANIFEST: baselineSource ?? '',
        SPACEFACE_EVIDENCE_PLAYER_STORE: '',
        SPACEFACE_EVIDENCE_HIDE_WINDOW: '',
        SPACEFACE_EVIDENCE_SHOW_INACTIVE: '1',
        SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: '1',
        SPACEFACE_EVIDENCE_CONTENT_SIZE: `${viewport.width}x${viewport.height}`,
        SPACEFACE_LAUNCH_RECEIPT: '',
        SPACEFACE_USER_CONTENT_DIR: '',
      },
    });
    trace(`desktop shell -> ${path.relative(ROOT, webRoot) || '.'} (disposable profile)`);
    electronApp = await pw._electron.launch(electronLaunch.options);
    electronApp.process().stderr?.on('data', chunk => { serverLog = (serverLog + chunk).slice(-4000); });
    page = await electronApp.firstWindow({ timeout: T(60000) });
    installCspSafePlaywrightPolling(page);
  } else {
    stage = 'server';
    url = await startBrowserServer();
    const args = chromiumSoftware
      ? ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader']
      : chromiumHardware ? ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--disable-software-rasterizer'] : [];
    if (chromiumSoftware) trace('Chromium software WebGL requested');
    if (chromiumHardware) trace('Chromium native D3D11 WebGL requested');
    const executablePath = process.env.SF_CHROMIUM?.trim();
    if (profileDir) {
      cacheBytesBefore = profileCacheBytes(profileDir);
      const context = await pw.chromium.launchPersistentContext(profileDir, { headless: true, timeout: T(30000), args, viewport, ...(executablePath ? { executablePath } : chromiumHardware ? { channel: 'chromium' } : {}) });
      browser = context;
      page = context.pages()[0] ?? await context.newPage();
    } else {
      browser = await pw.chromium.launch({ headless: true, timeout: T(30000), args,
        ...(executablePath ? { executablePath } : chromiumHardware ? { channel: 'chromium' } : {}) });
      page = await browser.newPage({ viewport });
    }
  }

  stage = 'title';
  page.on('console', msg => {
    // The launcher serves the shared player store; this static server does not, so its 404 is by design.
    if (msg.type() === 'error' && msg.location().url?.endsWith('/__spaceface_player_store')
      && /404/.test(msg.text())) return;
    // The renderer can catch a failed upload and still reach flight. Treat a
    // native buffer size mismatch as a broken draw even when logged as a warning.
    if (msg.type() === 'error' || (msg.type() === 'warning'
      && /THREE\.WebGLAttributes: The size of the buffer attribute/.test(msg.text()))) consoleErrors.push(`${msg.text()} @${msg.location().url}`);
    if (msg.type() === 'warning' && /^\[(SpaceFace|boot|startup|render|load)\]/.test(msg.text()) && consoleWarnings.length < 40) {
      const row = { text: msg.text().slice(0, 300), args: null };
      consoleWarnings.push(row);
      const job = Promise.all(msg.args().slice(1).map(arg => arg.jsonValue().catch(() => null)))
        .then(values => {
          if (values.length) row.args = JSON.stringify(values).slice(0, 8000);
          trace(`console warning: ${row.text}${row.args ? ` ${row.args.slice(0, 2000)}` : ''}`);
        }, () => {})
        .finally(() => pendingWarnings.delete(job));
      pendingWarnings.add(job);
    }
  });
  page.on('pageerror', error => pageErrors.push(String(error.message || error)));
  page.on('requestfailed', req => failedRequests.push(`${req.url()} ${req.failure()?.errorText ?? ''}`));
  page.on('response', response => {
    if (response.status() >= 400) httpErrors.push(`${response.status()} ${response.url()}`);
  });
  const title = page.locator('[data-screen="mainMenu"]:visible').first();
  if (useElectron) {
    // Use Electron's own initial navigation, including its CSP and app bootstrap.
    await page.waitForURL(candidate => candidate.hostname === '127.0.0.1',
      { waitUntil: 'domcontentloaded', timeout: T(60000) });
    url = assertIsolatedElectronRootUrl(page.url());
    if (requestedPort !== null && Number(new URL(url).port) !== requestedPort) {
      throw new Error(`Desktop shell opened an unexpected port at ${url}`);
    }
    desktopGraphics = await withPlaywrightDeadline(T(10000), () => new Error('Desktop graphics mode was not reported'),
      () => electronApp.evaluate(({ app }) => ({
        angle: app.commandLine.getSwitchValue('use-angle') || null,
        hardwareAcceleration: app.isHardwareAccelerationEnabled(),
      })));
    if (process.platform === 'win32' && process.env.SPACEFACE_EVIDENCE_HARDWARE_GPU !== '1'
      && (desktopGraphics.angle !== 'swiftshader-webgl' || desktopGraphics.hardwareAcceleration !== false)) {
      throw new Error(`Desktop shell did not select software graphics: ${JSON.stringify(desktopGraphics)}`);
    }
    trace(`desktop graphics ${JSON.stringify(desktopGraphics)}`);
    trace(`desktop shell ready at ${url}`);
  } else {
    if (matureSwarmCadence) {
      const captureUrl = new URL(url);
      captureUrl.searchParams.set('flightCadence', cadenceSeconds);
      url = captureUrl.href;
    }
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: T(60000) });
  }
  if (baselineSource) {
    const identityResponse = await fetch(new URL('/__source_overlay_identity', url), { signal: AbortSignal.timeout(T(10000)) });
    if (!identityResponse.ok) throw new Error(`The source overlay identity endpoint returned ${identityResponse.status}`);
    const { sourceCommit, sourceOverlayDigest, strictRuntimeIsolation = false, fileCount } = await identityResponse.json();
    if (typeof strictRuntimeIsolation !== 'boolean' || !Number.isInteger(fileCount) || fileCount < 1
        || !/^[a-f0-9]{40}$/.test(sourceCommit ?? '') || !/^[a-f0-9]{64}$/.test(sourceOverlayDigest ?? '')) {
      throw new Error('The server did not confirm the pinned source overlay');
    }
    sourceOverlay = { sourceCommit, sourceOverlayDigest, strictRuntimeIsolation, fileCount };
    trace(`source overlay ${sourceCommit} — ${sourceOverlayDigest}`);
  }
  await title.waitFor({ timeout: T(90000) });
  const titleReadyAt = coldLaunch ? performance.now() : null;
  doorTimes.probeToTitleMs = Math.round(performance.now() - startedAt);
  record('TITLE', true, 'main menu visible');
  // A title screenshot can leave several extra seconds for shader warmup before the dash.
  const titleImage = coldLaunch || inputLatencyRate !== null ? null : await captureScreen('01-title.png');
  // The source title can be interactive before main.js installs the renderer.
  // Wait for that handoff before testing the native backend.
  if (sourceRoot) {
    await page.waitForFunction(() => typeof window.SF === 'object', null, { timeout: T(60000) }).catch(() => {});
  }
  if (chromiumHardware && !coldLaunch && !verifyFlightAdapter) {
    let observed = titleImage ? resolutionEvidence.captures['01-title.png'] : null;
    if (!observed?.gpu?.renderer) {
      // A cold source boot can still be compiling when the title is already
      // visible. Don't race a second evaluation against renderer initialization.
      await page.waitForFunction(() => Boolean(window.SF?.state?.render?.gpu?.renderer), null,
        { timeout: T(60000) });
      observed = await withPlaywrightDeadline(T(2500), () => new Error('Native backend observation did not respond'),
        () => page.evaluate(readPlayerBuildResolution));
    }
    const gpu = observed?.gpu;
    if (gpu?.software !== false || !/D3D11|Direct3D11/i.test(gpu.renderer ?? '')) {
      throw new Error(`Native D3D11 was not confirmed: ${gpu?.renderer ?? 'unavailable'}`);
    }
    if (matureSwarmCadence && !/Intel.*0x0*7d45\b/i.test(gpu.renderer)) {
      throw new Error(`The CX-001 Intel reference GPU was not confirmed: ${gpu.renderer}`);
    }
    record('CHROMIUM_HARDWARE', true, gpu.renderer);
  }

  const hooks = await page.evaluate(() => ({
    SF: typeof window.SF,
    WITNESS: typeof window.__SF_WITNESS__,
    FRAME_TRUTH: typeof window.__SF_FRAME_TRUTH__,
    POSE_AGE: typeof window.__SF_POSE_AGE__,
  }));
  if (sourceRoot) record('SOURCE_OBSERVER', hooks.SF === 'object', `window.SF=${hooks.SF}`);
  else record('NO_DEV_HOOKS', Object.values(hooks).every(value => value === 'undefined'), JSON.stringify(hooks));
  if (noLiveFootage) await checkLiveFootage('title', true);
  if (inputLatencyRate !== null) await selectInputLatencyRate(inputLatencyRate);

  if (adventureOnly) await checkAdventureDoor();
  else await checkSwarmDoor();

  async function checkSwarmDoor() {
    stage = 'Swarm launch';
    if (coldLaunch) {
      await dwellBefore(title.locator('[data-action="swarm"]').first(), titleDwellMs, 'actualTitleDwellMs', titleReadyAt);
    }
    // The visible door opens the preparation card. Measure launch from its actual
    // submit button, after any ship and arena choices, on a fresh profile too.
    await pressTitleAction(page, 'swarm', { timeout: T(30000) });
    const launchButton = page.getByRole('button', { name: 'Launch round 1', exact: true });
    await launchButton.waitFor({ state: 'visible', timeout: T(30000) });
    if (swarmArena) await selectSwarmArena();
    // The release journey makes the door's own selection steps before Launch, so a
    // yard or starting-gun break fails the shipped route, not only a side check.
    if (verifyFlightAdapter) {
      const setup = await selectSwarmStarterAndGun(page, { timeoutMs: T(60000) });
      record('SWARM_STARTER_SELECTED', true,
        `${setup.starterId} (${setup.hullId}) with ${setup.gunDefId} starting gun`);
    }
    if (coldLaunch) await dwellBefore(launchButton, setupDwellMs, 'actualSetupDwellMs');
    const launchSwarm = () => launchButton.click({ timeout: T(30000) });
    const beforeSwarmLaunch = await observeBeforeLaunch();
    const captureSwarmReveal = async (foundryProjection) => {
      if (!swarmArena && !smallViewport) await recordFoundryFirstScreen(foundryProjection);
      if (coldLaunch && Number.isFinite(swarmLaunchEvidence?.reveal?.atMs)) {
        // The input witness has already stamped its own clock; the reveal capture can therefore
        // double as the required 600 ms body census without costing the launch measurement.
        await page.waitForFunction(
          (atMs) => window.performance.now() >= atMs + 600,
          swarmLaunchEvidence.reveal.atMs,
          { timeout: T(5000) },
        ).catch(() => null);
        swarmLaunchEvidence.undrawnSolidAt600Ms = await page.evaluate(() => {
          const census = window.SF?.state?.render?.streamingCensus;
          return census ? {
            atMs: window.performance.now(),
            count: census.solidUndrawn600 ?? 0,
            sample: Array.isArray(census.solidUndrawn) ? census.solidUndrawn.slice(0, 8) : [],
          } : null;
        }).catch(() => null);
        // Measure the first fight, not the idle stretch before it: hold fire (LMB) and press the
        // first power (Digit1) right here after reveal, then sample the lane timing for 3 s from
        // that press. (LIFE-22 removed the hidden rehearsal that warmed combat code, so this is
        // the number that says whether the first volley, power and kill now stutter.)
        let firstCombat = null;
        let firstCombatError = null;
        let firstCombatInputAtMs = null;
        try {
          await page.mouse.move(viewport.width / 2 + 8, viewport.height / 2 + 2);
          await page.mouse.down({ button: 'left' });
          firstCombatInputAtMs = await page.evaluate(() => performance.now());
          await page.keyboard.press('Digit1');
          await page.waitForFunction(atMs => performance.now() >= atMs + 3000, firstCombatInputAtMs,
            { timeout: T(8000) }).catch(() => null);
          firstCombat = await page.evaluate(([start, end]) => window.__SF_LANE_FLIGHT_TIMING__?.(start, end) ?? null,
            [firstCombatInputAtMs, firstCombatInputAtMs + 3000]);
        } catch (error) {
          firstCombatError = String(error?.message || error).slice(0, 160);
        } finally {
          await page.mouse.up({ button: 'left' }).catch(() => {});
        }
        swarmLaunchEvidence.firstCombat = firstCombat;
        if (firstCombatInputAtMs !== null) swarmLaunchEvidence.firstCombatInputAtMs = firstCombatInputAtMs;
        record('SWARM_FIRST_COMBAT', firstCombat?.completeStepSamples > 0 && !firstCombat.fault && !firstCombat.unpublishedSteps,
          firstCombat ? `${firstCombat.completeStepSamples} steps in 3 s from first input, p50 ${firstCombat.completeStepMsP50} ms, p95 ${firstCombat.completeStepMsP95} ms, p99 ${firstCombat.completeStepMsP99} ms, max ${firstCombat.completeStepMsMax} ms, ${firstCombat.unpublishedSteps} unpublished`
            : firstCombatError ?? 'Worker timing unavailable');
      }
      const state = await page.evaluate(readFlightState);
      if (swarmArena) await recordSwarmArenaFlight(state);
      const file = '02-swarm-reveal.png';
      await capture(file);
      const picture = resolutionEvidence.captures[file];
      picture.foundryLighting = await withPlaywrightDeadline(T(2000),
        () => new Error('Foundry lighting observation did not respond'),
        () => page.evaluate(readFoundryLightingReceipt))
        .catch(error => ({ status: 'unavailable', reason: String(error?.message || error).slice(0, 160) }));
      if (coldLaunch) picture.capturedAfterControlWitness = swarmLaunchEvidence?.status === 'submitted';
      if (coldLaunch && chromiumHardware) {
        const gpu = picture?.gpu;
        if (gpu?.software !== false || !/D3D11|Direct3D11/i.test(gpu.renderer ?? '')) {
          throw new Error(`Native D3D11 was not confirmed: ${gpu?.renderer ?? 'unavailable'}`);
        }
        record('CHROMIUM_HARDWARE', true, gpu.renderer);
      }
      const raster = picture?.worldRaster;
      record('SWARM_REVEAL', Boolean(state.player && state.bodies > 0 && raster?.width > 0 && raster?.height > 0),
        `player=${Boolean(state.player)}, bodies=${state.bodies}, raster=${raster?.width ?? 0}x${raster?.height ?? 0}`);
    };
    if (!coldLaunch) {
      await launchSwarm();
      trace('Swarm launch submitted');
    }
    if (inputLatencyRate !== null) {
      stage = 'Swarm input latency';
      await observeFlightOpening('SWARM', beforeSwarmLaunch);
      await page.mouse.move(viewport.width / 2 + 8, viewport.height / 2 + 2);
      inputLatencyEvidence = await measureInputLatency(page, { rate: inputLatencyRate, requested: inputLatencySamples, timeout: T });
      const sample = inputLatencyEvidence;
      record('SWARM_INPUT_LATENCY', sample.meetsTargets,
        `${sample.submitted}/${sample.requested} submitted, ${sample.timeouts} timeouts, ${sample.unattempted} unattempted; median ${sample.medianMs?.toFixed(1) ?? '?'} ms, p95 ${sample.p95Ms?.toFixed(1) ?? '?'} ms, cadence ${sample.drawIntervals.observedHz?.toFixed(1) ?? '?'} Hz`
        + (sample.interruption ? `, ${sample.interruption}` : ''));
    } else if (swarmLaunchOnly) {
      if (coldLaunch) await checkSwarmColdLaunch(launchSwarm, beforeSwarmLaunch, captureSwarmReveal);
      else await observeFlightOpening('SWARM', beforeSwarmLaunch, captureSwarmReveal);
    } else if (menuCycles) {
      await runPlayerMenuCycles(beforeSwarmLaunch);
    } else if (swarmAgainOnly && !sourceRoot) {
      await runPlayerAgainCycles(beforeSwarmLaunch);
    } else if (swarmAgainOnly) {
      await observeFlightOpening('SWARM', beforeSwarmLaunch);
      await runSwarmAgainCycles();
    } else if (matureSwarmCadence) {
      await checkFlight('SWARM', '02-swarm-flight-a.png', '03-swarm-flight-b.png', beforeSwarmLaunch);
    } else {
      await checkFlight('SWARM', '02-swarm-flight-a.png', '03-swarm-flight-b.png', beforeSwarmLaunch);
      await captureScreen('04-swarm-pause.png');

      // Only the hardware player-bundle release probes focus and context loss. Native
      // desktop focus belongs to the shell, which ignores window blur once attached.
      if (verifyFlightAdapter) {
        await runSwarmJourneyRecovery();
        await openPauseInFlight('SWARM');
      }
      stage = 'Swarm retire';
      await retireSwarm();
      record('SWARM_RUN_OVER', true, 'retiring the run reaches the Run over plate with Again');
      await captureScreen('04b-swarm-run-over.png');
      if (!routeOnly) {
        stage = 'Swarm Again';
        const beforeSwarmAgain = await observeBeforeLaunch();
        await page.locator('button[data-action="again"]:visible').first().click({ timeout: T(15000) });
        await checkFlight('SWARM_AGAIN', '04c-again-flight-a.png', '04d-again-flight-b.png', beforeSwarmAgain);
        // checkFlight leaves the pause sheet open. Retire the retry through the same controls.
        stage = 'Swarm retire after Again';
        await retireSwarm();
      }
      if (!swarmArena) {
        stage = 'Title return';
        await page.locator('.sf-runover button[data-action="menu"]:visible').first().click({ timeout: T(15000) });
        await title.waitFor({ timeout: T(30000) });
        recordUiObservation('title-return', await page.evaluate(readPlayerJourneyUiState));
        record('TITLE_RETURN', true, 'Run over Menu returned to the visible title in the same session');
        await checkAdventureDoor();
      }
    }
  }
} catch (error) {
  record('PROBE_CRASH', false, `${stage}: ${String(error.message || error)}`);
  if (page && !page.isClosed()) {
    // Locator evaluation has a timeout even if the renderer has stopped processing input.
    failureState = await page.locator('body').evaluate(body => {
      const overlay = body.querySelector('#boot-overlay');
      const render = window.SF?.state?.render;
      return {
        overlayHidden: overlay?.classList.contains('hidden'),
        loadingStage: overlay?.dataset.loadingStage,
        loading: overlay?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 300),
        screen: [...body.querySelectorAll('#screens [data-screen]')].find(el => el.getClientRects().length)?.dataset.screen,
        firstPlayableFrameAt: render?.loadSession?.paint?.firstPlayableFrameAt,
        veilLiftReason: render?.loadSession?.veil.liftReason,
        openingAdmission: render?.loadSession?.picture.preSubmitValidation?.reason,
      };
    }, undefined, { timeout: 2500 }).catch(() => null);
    await capture('failure.png').catch(() => {});
  }
} finally {
  await refreshLoadTimedOutStages();
  if (loadTimedOutStages?.length) {
    trace(`load timed-out stages (${loadTimedOutStages.length}): ${JSON.stringify(loadTimedOutStages).slice(0, 2000)}`);
  }
  await Promise.race([Promise.allSettled([...pendingWarnings]), new Promise(resolve => setTimeout(resolve, 3000))]);
  server?.kill();
  await browser?.close().catch(() => {});
  if (electronApp) {
    try {
      await withPlaywrightDeadline(12000, () => new Error('Desktop shell did not close in time'),
        () => electronApp.close());
      electronLaunch.cleanup({ runtimeClosed: true });
    } catch (error) {
      record('ELECTRON_CLEANUP', false, String(error.message || error));
    }
  }
}

// A request cancelled by the smoke's own reload/navigation (the parse-time boot movie) is not a
// failure — check-game-playable reports the same shape as "cancelled (not a failure)". Any real
// network failure (404, reset, refused) still fails this row.
const cancelledRequests = failedRequests.filter((row) => /net::ERR_ABORTED/.test(row));
const realRequestFailures = failedRequests.filter((row) => !/net::ERR_ABORTED/.test(row));
record('NO_CONSOLE_ERRORS', consoleErrors.length === 0 && pageErrors.length === 0 && realRequestFailures.length === 0,
  `console=${consoleErrors.length} page=${pageErrors.length} requests=${realRequestFailures.length}`
  + (cancelledRequests.length ? ` cancelled-on-navigation=${cancelledRequests.length}` : '')
  + (consoleErrors.length ? ` first: ${consoleErrors[0]}` : '')
  + (pageErrors.length ? ` page-first: ${pageErrors[0]}` : '')
  + (realRequestFailures.length ? ` req-first: ${realRequestFailures[0]}` : ''));

// Copy the page's one load report into this process before a report write (the page may be
// closed by the time the final report is written). Rows already captured survive a failed read.
async function refreshLoadTimedOutStages() {
  if (!page || page.isClosed()) return loadTimedOutStages;
  const rows = await withPlaywrightDeadline(T(5000), () => new Error('Load report did not respond'),
    () => page.evaluate(() => {
      const timedOut = window.SF?.state?.render?.loadSession?.report?.timedOutStages;
      if (!Array.isArray(timedOut)) return null;
      return timedOut.map(row => {
        let pending = row?.pending ?? null;
        try { pending = JSON.parse(JSON.stringify(pending)); } catch { pending = String(pending); }
        return { stage: String(row?.stage ?? 'load-stage'), ms: Number.isFinite(row?.ms) ? row.ms : null, pending };
      });
    })).catch(() => null);
  if (rows !== null) loadTimedOutStages = rows;
  return loadTimedOutStages;
}

function writeReport(ok) {
  const destination = path.join(OUT, 'report.json');
  const temporary = `${destination}.tmp`;
  const report = {
    ok, runtime, chromiumSoftware, chromiumHardware, desktopGraphics, webRoot, sourceRoot,
    hostDigest: releaseHost?.hostDigest,
    frames, resolutionEvidence, openingEvidence, flightCadenceEvidence, liveFootageAblation, results, failureState,
    flightCadencePlan: flightCadence ? { requestedMs: cadenceBudgetMs, probeBudgetMs, frameLedger, ...(flightFire ? { flightFire } : {}),
      baselineEligible: matureSwarmCadence && !ablation && ok } : undefined,
    ablation: sfx === 'footage0' ? { variant: sfx, activation: liveFootageAblation, restore: { status: 'disposable-page' } } : ablation,
    ...(swarmAgainOnly ? { swarmAgainEvidence: swarmAgainEvidence ?? null } : {}),
    ...(swarmAgainSoak ? { swarmAgainSoak } : {}),
    ...((baselineSource || coldLaunch) ? { sourceOverlay: sourceOverlay ?? null } : {}),
    ...(coldLaunch ? { launchDwell,
      swarmLaunchEvidence: swarmLaunchEvidence ?? { status: 'unavailable', reason: 'Cold launch was not reached' } } : {}),
    swarmArena, swarmSpaceStageEvidence, foundryFirstScreenEvidence,
    ...(inputLatencyRate === null ? {} : { inputLatencyEvidence: inputLatencyEvidence ?? null }),
    doorTimes, controlTraces,
    ...(profileDir ? { profile: { dir: profileDir, cacheBytesBefore, cacheBytesAfter: profileCacheBytes(profileDir), warm: cacheBytesBefore > 0 } } : {}),
    scope: adventureOnly ? 'adventure' : inputLatencyRate !== null ? 'swarm-input-latency' : swarmAgainOnly ? 'swarm-again' : menuCycles ? 'swarm-menu' : swarmLaunchOnly ? 'swarm-launch' : swarmArena ? 'swarm-arena' : ablation ? 'flight-cadence-ablation'
      : matureSwarmCadence ? 'swarm-cadence' : 'player-route',
    consoleErrors, consoleWarnings, loadReport: { timedOutStages: loadTimedOutStages },
    pageErrors, failedRequests, httpErrors, serverLog,
  };
  // Record visible conflicts, first-use stalls and remaining stage costs beside the release decision.
  report.releaseEvidence = summarizeReleaseEvidence(report, { conflicts: journeyEvidence.conflicts });
  writeFileSync(temporary, JSON.stringify(report, null, 2) + '\n');
  renameSync(temporary, destination);
}
const failed = results.filter((r) => !r.pass);
writeReport(failed.length === 0);
trace(failed.length ? `${failed.length} failure(s). Server log tail:\n${serverLog.slice(-2000)}`
  : adventureOnly ? 'Adventure route check passed' : inputLatencyRate !== null ? 'Swarm input latency capture completed'
    : swarmAgainOnly ? 'Swarm Again control check passed' : menuCycles ? 'Swarm Menu relaunch check passed' : swarmLaunchOnly ? 'Swarm launch checks passed'
    : matureSwarmCadence ? 'Swarm cadence capture completed' : 'all player-bundle checks passed');
process.exit(failed.length ? 1 : 0);
