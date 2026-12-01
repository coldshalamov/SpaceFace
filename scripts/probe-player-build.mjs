// scripts/probe-player-build.mjs — smoke for the LEAN PLAYER BUNDLE (build/web).
//
// Boots the bundled game headless in Chromium against server.js with
// SPACEFACE_WEB_ROOT=build/web (the exact player server route) and walks the two
// player doors with DOM only — the player bundle ships no window.SF and no probe
// hooks, so nothing here may touch them (that's part of the assertion):
//
//   title → SWARM round 1 flight (screenshot, thrust motion, Esc pause)
//   title → Adventure New Game flight (screenshot, thrust motion, Esc pause)
//   zero console errors; window.SF / __SF_WITNESS__ / __SF_FRAME_TRUTH__ /
//   __SF_POSE_AGE__ all absent
//
//   node scripts/probe-player-build.mjs
//   Screenshots land in .devshots/player-build/.
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdirSync, appendFileSync } from 'node:fs';
import path from 'node:path';

// Trace goes to a file as well as stdout: a saturated machine + lock queue can swallow
// stdout capture, and an empty log is worse than no log.
const TRACE_PATH = path.join(fileURLToPath(new URL('../', import.meta.url)), '.devshots', 'player-build', 'smoke-trace.log');
try { appendFileSync(TRACE_PATH, `\n=== probe-player-build ${new Date().toISOString()} ===\n`); } catch {}
function trace(message) {
  console.log(message);
  try { appendFileSync(TRACE_PATH, `${message}\n`); } catch {}
}
process.on('unhandledRejection', (err) => {
  trace(`UNHANDLED REJECTION: ${String(err && err.stack || err)}`);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  trace(`UNCAUGHT EXCEPTION: ${String(err && err.stack || err)}`);
  process.exit(1);
});
import { loadPlaywright } from './lib/load-playwright.mjs';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';
import { pressNewGame } from './lib/titleRoute.mjs';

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

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = path.join(ROOT, '.devshots', 'player-build');
mkdirSync(OUT, { recursive: true });
const T = (ms) => ms;
const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  trace(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

// DOM-only flight signal (the player build ships no window.SF): live HUD, screens
// closed, canvas up, loading overlay gone — same shape check-electron-packaged uses.
function waitForFlightDom() {
  const hud = document.getElementById('hud');
  const screens = document.getElementById('screens');
  const canvas = document.getElementById('gl-canvas');
  const loading = document.getElementById('boot-overlay');
  const hudReady = !!hud && hud.getAttribute('aria-hidden') !== 'true' && hud.inert !== true;
  const screensClosed = !!screens && screens.getAttribute('aria-hidden') === 'true'
    && getComputedStyle(screens).display === 'none';
  const rect = canvas && canvas.getBoundingClientRect();
  const canvasReady = !!rect && rect.width > 100 && rect.height > 100
    && getComputedStyle(canvas).visibility !== 'hidden';
  const loadingHidden = !loading || loading.classList.contains('hidden')
    || getComputedStyle(loading).display === 'none';
  return hudReady && screensClosed && canvasReady && loadingHidden;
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

const port = await findFreePort(8377);
const url = `http://127.0.0.1:${port}/`;
trace(`player bundle server -> ${url} (root build/web)`);
const server = spawn(process.execPath, ['server.js', String(port)], {
  cwd: ROOT,
  env: {
    ...process.env,
    SPACEFACE_WEB_ROOT: 'build/web',
    NODE_ENV: 'production',
    SPACEFACE_PLAYER_STORE_DIR: '',
  },
  stdio: ['ignore', 'ignore', 'pipe'],
  windowsHide: true,
});
let serverLog = '';
server.stderr.on('data', (chunk) => { serverLog += String(chunk); if (serverLog.length > 4000) serverLog = serverLog.slice(-4000); });
for (let i = 0; i < 40; i++) {
  if (server.exitCode != null) throw new Error(`player server exited early\n${serverLog}`);
  try { if ((await fetch(url)).ok) break; } catch (_) {}
  await new Promise((r) => setTimeout(r, 250));
}
if (server.exitCode != null) throw new Error(`player server never came up\n${serverLog}`);

const pw = await loadPlaywright();
const browser = await pw.chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1536, height: 864 } });
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    const loc = msg.location();
    consoleErrors.push(`${msg.text()} @${loc.url}:${loc.lineNumber}:${loc.columnNumber}`);
  }
});
page.on('pageerror', (err) => pageErrors.push(String(err && err.message || err)));
page.on('requestfailed', (req) => failedRequests.push(`${req.url()} ${(req.failure() || {}).errorText || ''}`));

try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: T(60000) });
  await page.locator('[data-screen="mainMenu"]').first().waitFor({ state: 'visible', timeout: T(90000) });
  record('TITLE', true, 'main menu visible from the player bundle');
  await page.screenshot({ path: path.join(OUT, '01-title.png') });

  const hooks = await page.evaluate(() => ({
    SF: typeof window.SF,
    WITNESS: typeof window.__SF_WITNESS__,
    FRAME_TRUTH: typeof window.__SF_FRAME_TRUTH__,
    POSE_AGE: typeof window.__SF_POSE_AGE__,
  }));
  record('NO_DEV_HOOKS', hooks.SF === 'undefined' && hooks.WITNESS === 'undefined'
    && hooks.FRAME_TRUTH === 'undefined' && hooks.POSE_AGE === 'undefined',
    `window.SF=${hooks.SF} witness=${hooks.WITNESS} frameTruth=${hooks.FRAME_TRUTH} poseAge=${hooks.POSE_AGE}`);

  // --- Swarm door ---
  await page.locator('#screens button[data-action="swarm"]:visible').click({ timeout: T(30000) });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: T(30000) });
  await page.waitForFunction(waitForFlightDom, null, { timeout: T(180000) });
  await page.waitForTimeout(3000);
  const swarmShotA = await page.screenshot({ path: path.join(OUT, '02-swarm-flight-a.png') });
  await page.keyboard.down('w');
  await page.waitForTimeout(1500);
  const swarmShotB = await page.screenshot({ path: path.join(OUT, '03-swarm-flight-b.png') });
  await page.keyboard.up('w');
  const swarmMotion = !swarmShotA.equals(swarmShotB);
  record('SWARM_FLIGHT', true, `flight canvas live, thrust motion pixel-diff=${swarmMotion}`);
  if (!swarmMotion) record('SWARM_MOTION', false, 'ship did not move under thrust');
  await page.keyboard.press('Escape');
  await page.locator('[data-screen="pause"]').first().waitFor({ state: 'visible', timeout: T(15000) });
  record('SWARM_CONTROL', true, 'Esc pause opened in flight');
  await page.screenshot({ path: path.join(OUT, '04-swarm-pause.png') });

  // --- Run over -> Again, the replay door a real player uses after a run ends ---
  await page.getByRole('button', { name: 'End run', exact: true }).click({ timeout: T(15000) });
  await page.getByRole('button', { name: 'Retire run', exact: true }).click({ timeout: T(15000) });
  await page.locator('button[data-action="again"]').first().waitFor({ state: 'visible', timeout: T(120000) });
  record('SWARM_RUN_OVER', true, 'retiring the run reaches the Run over plate with Again');
  await page.screenshot({ path: path.join(OUT, '04b-swarm-run-over.png') });
  await page.locator('button[data-action="again"]').first().click({ timeout: T(15000) });
  await page.waitForFunction(waitForFlightDom, null, { timeout: T(180000) });
  record('SWARM_AGAIN_FLIGHT', true, 'Again launched the next round into live flight');

  // --- Adventure door (fresh boot) ---
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-screen="mainMenu"]').first().waitFor({ state: 'visible', timeout: T(90000) });
  await pressNewGame(page);
  await page.getByRole('button', { name: 'Launch', exact: true }).click({ timeout: T(30000) });
  await page.waitForFunction(waitForFlightDom, null, { timeout: T(180000) });
  await page.waitForTimeout(3000);
  const advShotA = await page.screenshot({ path: path.join(OUT, '05-adventure-flight-a.png') });
  await page.keyboard.down('w');
  await page.waitForTimeout(1500);
  const advShotB = await page.screenshot({ path: path.join(OUT, '06-adventure-flight-b.png') });
  await page.keyboard.up('w');
  const advMotion = !advShotA.equals(advShotB);
  record('ADVENTURE_FLIGHT', true, `flight canvas live, thrust motion pixel-diff=${advMotion}`);
  if (!advMotion) record('ADVENTURE_MOTION', false, 'ship did not move under thrust');
  await page.keyboard.press('Escape');
  await page.locator('[data-screen="pause"]').first().waitFor({ state: 'visible', timeout: T(15000) });
  record('ADVENTURE_CONTROL', true, 'Esc pause opened in flight');
  await page.screenshot({ path: path.join(OUT, '07-adventure-pause.png') });
} catch (error) {
  record('PROBE_CRASH', false, String(error && error.message || error));
} finally {
  await browser.close().catch(() => {});
  server.kill();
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

const failed = results.filter((r) => !r.pass);
for (const r of results) trace(`${r.pass ? 'ok  ' : 'FAIL'} ${r.name}`);
trace(failed.length ? `${failed.length} failure(s). Server log tail:\n${serverLog.slice(-2000)}` : 'all player-bundle checks passed');
process.exit(failed.length ? 1 : 0);
