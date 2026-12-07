// scripts/check-game-playable.mjs — "is the game actually playable right now?"
//
// WHY THIS EXISTS
// ---------------
// This repo has ~400 npm checks and the game still shipped two days in a row where the player's
// ship did not render, the vitals all read 0, the contact roster was empty and the controls did
// nothing — while checks stayed green. Every one of those checks inspects a module in isolation.
// None of them boots the game and asks whether a person could play it.
//
// So this check is deliberately NOT a unit test and deliberately NOT thorough. It boots the real
// game through the real route and asserts the six things that are true of every playable session
// and false of every broken one:
//
//   1. BOOT      the main menu appears                  (catches: freeze on the loading screen)
//   2. LAUNCH    flight starts                          (catches: freeze after Launch)
//   3. PILOT     the player has a hull, fuel and a gun  (catches: entity built without data)
//   4. HULL      the player's ship mesh is in the scene (catches: invisible ship)
//   5. WORLD     other entities exist                   (catches: empty sector)
//   6. CONTROLS  a thrust key changes the ship's speed  (catches: dead input)
//   7. CLEAN     no uncaught exception during any of it (catches: a throw killing the frame)
//   7b. SHADER   no shader compile/link error            (catches: a material drawing black)
//
// Run for affected boot/launch/live-hull/thrust/save-return claims at a coherent gameplay
// integration boundary, or to resolve a failed/conflicting route. Harmless docs/mechanical edits
// do not need a boot; owner tuning starts with focused tests/fixtures. A red route is a failure
// to handle, not proof that the latest edit caused it. See docs/VALIDATION_WORKFLOW.md.
//
//   node scripts/check-game-playable.mjs            # Adventure New Game + Continue + Swarm door
//   node scripts/check-game-playable.mjs --swarm    # Swarm door round-1 launch only
//   node scripts/check-game-playable.mjs --circuit  # Temporary circuit, selected ship/drive
//   node scripts/check-game-playable.mjs --verbose  # also dump diagnostics on failure
//   node scripts/check-game-playable.mjs --web-root=build/show-<sha>
//                                                   # check the frozen build the owner plays
//   node scripts/check-game-playable.mjs --web-root=... --print-web-root
//                                                   # name the served root, boot nothing
//
// Deliberate non-goals: no screenshots, no pixel comparison, no golden files, no performance
// budget. Those belong to other checks. This checks basic route liveness, not every gameplay
// workflow, fun, appearance, or performance; choose an affected route for those claims.
import { pressTitleAction } from './lib/titleRoute.mjs';
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { createIsolatedElectronLaunch, assertIsolatedElectronRootUrl } from './lib/electronTestIsolation.mjs';
import { installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import { isExpectedNavigationTextureAbort } from './lib/browser-issues.mjs';
import { installGlDrawErrorObserver } from './lib/glDrawErrorObserver.mjs';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { constants as osConstants } from 'node:os';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';
import { describePlayerWebRoot, isolatedEvidencePlayerWebRootEnv, playerWebRootEnv, resolvePlayerWebRoot } from './lib/playerWebRoot.mjs';
const requireCjs = createRequire(import.meta.url);

const ROOT = fileURLToPath(new URL('../', import.meta.url));
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log([
    'Usage: node scripts/check-game-playable.mjs [options]',
    '',
    'Default: check Adventure New Game, Continue, and the Swarm opening.',
    '  --swarm              Check only the Swarm opening.',
    '  --circuit            Check the temporary circuit.',
    '  --electron           Use the isolated desktop shell.',
    '  --real-saves         Check copies of the player’s saved games.',
    '  --web-root=<dir>     Serve an existing player build.',
    '  --print-web-root     Print the resolved root and exit.',
    '  --verbose            Show additional failure diagnostics.',
  ].join('\n'));
  process.exit(0);
}

// --web-root=<dir> serves a frozen player bundle exactly as scripts/launch.mjs does (the
// same resolver, not a copy): the show build the owner plays, with no rebuild and no freshness
// check. Resolved before the lock guard so a mistyped root fails in a second with a clear message
// instead of waiting for a game slot; the default stays the live working tree.
let WEB_ROOT_DIR = null;
try {
  WEB_ROOT_DIR = resolvePlayerWebRoot({ root: ROOT });
} catch (error) {
  console.error(`check-game-playable: ${error.message}`);
  process.exit(2);
}
const WEB_ROOT_LABEL = describePlayerWebRoot(WEB_ROOT_DIR, ROOT);
// --print-web-root answers "what would this run serve?" without booting anything, so a receipt
// can name the exact bytes a check measured.
if (process.argv.includes('--print-web-root')) {
  console.log(`webRoot: ${WEB_ROOT_LABEL}`);
  if (WEB_ROOT_DIR) console.log(`webRootDir: ${WEB_ROOT_DIR}`);
  process.exit(0);
}

if (!inheritedOwnerHoldsLock()) {
  const lockScript = fileURLToPath(new URL('./fleet/game-lock.mjs', import.meta.url));
  const playableScript = fileURLToPath(import.meta.url);
  const lock = spawn(process.execPath, [
    lockScript, 'run', '--', 'node', ...process.execArgv, playableScript, ...process.argv.slice(2),
  ], { stdio: 'inherit', windowsHide: true });

  // Windows console control events also reach the lock's console process. Let that
  // process request job cleanup, since ChildProcess.kill forcibly terminates it there.
  const signals = process.platform === 'win32' ? ['SIGINT', 'SIGBREAK'] : ['SIGINT', 'SIGTERM'];
  const forwardSignal = (signal) => {
    if (process.platform !== 'win32') lock.kill(signal);
  };
  for (const signal of signals) process.on(signal, forwardSignal);
  lock.once('error', (error) => console.error(`[game-lock] ${error.message}`));
  const [code, signal] = await new Promise((resolve) => lock.once('close', (...result) => resolve(result)));
  for (const signal of signals) process.off(signal, forwardSignal);
  if (signal && process.platform !== 'win32') process.kill(process.pid, signal);
  process.exit(code ?? (signal ? 128 + (osConstants.signals[signal] ?? 0) : 1));
}

const VERBOSE = process.argv.includes('--verbose');
// Every readiness wait below is wall-clock: a saturated machine makes a healthy game read as
// broken (DCL alone has measured 110s+ under parallel checks). SF_CHECK_BUDGET_SCALE multiplies
// them all so "slow" stays distinguishable from "dead"; gate.mjs --budget-scale=N sets it for its
// children. Default 1 is byte-identical to today's behaviour; failure text prints the real budget.
const BUDGET_SCALE = Math.max(1, Number(process.env.SF_CHECK_BUDGET_SCALE) || 1);
const T = (ms) => Math.round(ms * BUDGET_SCALE);
// --electron runs the SAME assertions through the route the player actually launches
// (Play SpaceFace.bat -> scripts/launch.mjs --build=player --shell=desktop -> electron/main.cjs). The browser route
// passing proves nothing about it: Electron serves a different web root, enforces a strict CSP the
// dev server does not, and runs a real GPU. A green browser check while the desktop app was
// unplayable is exactly how this check earned its --electron mode.
const ELECTRON = process.argv.includes('--electron');
// --real-saves loads the PLAYER'S OWN save files into the isolated profile's localStorage and
// presses Continue on them. A save/load round trip inside one build proves the round trip; it
// says nothing about a save written by an OLDER build, which is the case that broke. Saves are
// READ ONLY here: they are copied into a throwaway profile, never opened for writing.
const REAL_SAVES = process.argv.includes('--real-saves');
const SWARM = process.argv.includes('--swarm');
const CIRCUIT = process.argv.includes('--circuit');
const PHYSICS_VENUE = process.argv.find(arg => arg.startsWith('--physics='))?.slice('--physics='.length);
const NO_ROUNDTRIP = SWARM || CIRCUIT || !!PHYSICS_VENUE || process.argv.includes('--no-roundtrip');
// The default playable run checks both doors (Adventure New Game + Continue, then a cold-menu
// Swarm round-1 launch) so a Swarm-only startup break cannot hide behind an Adventure-only route.
const INCLUDE_SWARM = !SWARM && !REAL_SAVES && !CIRCUIT && !PHYSICS_VENUE && !process.argv.includes('--no-swarm');
// --player-profile launches Electron EXACTLY as Play SpaceFace.bat does: the canonical port
// 41788, the player's own user-data directory, their real settings profile and their real GPU
// state. The isolated evidence profile differs in every one of those, so a green isolated run is
// not evidence about the app the player actually launches. Back up the save directory before using
// this: the running game autosaves into it.
const PLAYER_PROFILE = process.argv.includes('--player-profile');
// --gl-errors installs scripts/lib/glDrawErrorObserver.mjs before the page's first script. It is a
// diagnostic overlay on the SAME route (not a different capture): draws the driver refuses are
// printed with their program, samplers and material, and the observer's cost (getError per draw)
// is why this stays opt-in rather than the default acceptance run.
// --gl-mode picks the observer's cost: `frame` (default; one error drain per renderer.render, a ring
// of that render's draws) or `perdraw` (getError around every draw, exact attribution, slow).
const GL_ERRORS = process.argv.includes('--gl-errors');
// Accept both `--flag=value` and `--flag value`: the run command is written with `=` everywhere
// else, and silently falling back to the default path loses the capture the run was started for.
function glOption(name, fallback) {
  const prefixed = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  if (prefixed) return prefixed.slice(name.length + 3) || fallback;
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
}
const GL_MODE = (() => {
  const mode = glOption('gl-mode', 'frame');
  return ['frame', 'perdraw', 'passive', 'minimal'].includes(mode) ? mode : 'frame';
})();
const GL_OUT = glOption('gl-out', null);
// --sim-lane worker boots the game with ?simLane=worker — the whole authoritative
// sim runs in a module Worker and presentation consumes the wire journal
// (S1 stage-8 flip verification lane). Browser route only: the isolated
// Electron root-url contract requires a query-free URL, so the desktop route
// cannot forward the lane flag without main.cjs plumbing.
const SIM_LANE_ARG = (() => { const i = process.argv.indexOf('--sim-lane'); return i > 0 ? process.argv[i + 1] : null; })();
const SIM_LANE_QUERY = SIM_LANE_ARG ? `?simLane=${encodeURIComponent(SIM_LANE_ARG)}` : '';
const SLOT_ARG = (() => { const i = process.argv.indexOf('--slot'); return i > 0 ? process.argv[i + 1] : null; })();
const pw = await loadPlaywright();
const { chromium } = pw;

const results = [];
const NLPAD = String.fromCharCode(10) + '      ';
let server = null;
let browser = null;
let electronApp = null;
let electronLaunch = null;
let routeBaseUrl = '';
let report_realSaves = null;
// A page reload aborts in-flight requests too, so an ERR_ABORTED has to be attributable to a
// PHASE or the harness ends up blaming the game for its own navigation.
let phase = 'startup';
const pageErrors = [];
// Shader link/compile failures. three.js reports them through console.error (checkShaderErrors is on by
// default), so they already land in pageErrors and fail CLEAN; they get their own named step because a
// material that fails VALIDATE_STATUS draws black rather than throwing, and "CLEAN" does not say that.
// 2026-08-21: a GLSL function definition injected inside main() shipped for weeks because the only
// material carrying it was on an invisible collision hull and never compiled.
const shaderErrors = [];
const missingAssets = [];
const diagnostics = [];
const invisibleAuthoredShips = [];
const consoleWarningWork = [];
const glRingWork = [];

function record(step, ok, detail) {
  results.push({ step, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${step.padEnd(14)} ${detail}`);
}

async function findFreePort(start) {
  for (let port = start; port < start + 80; port++) {
    const free = await new Promise((resolve) => {
      const s = createNetServer();
      s.once('error', () => resolve(false));
      s.once('listening', () => s.close(() => resolve(true)));
      s.listen(port, '127.0.0.1');
    });
    if (free) return port;
  }
  throw new Error('no free port');
}

async function startServer() {
  const port = await findFreePort(8360);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT,
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '', ...playerWebRootEnv(WEB_ROOT_DIR) },
    stdio: ['ignore', 'ignore', 'ignore'],
    windowsHide: true,
  });
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) throw new Error('dev server exited before it was reachable');
    try { if ((await fetch(url)).ok) return { baseUrl: url, kill: () => child.kill() }; } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error('dev server never became reachable');
}

// Condense the in-page observer into the few lines a human reads. The full snapshot (every
// refused draw with its program, sampler units, material textures and geometry) is written to
// --gl-out so the file, not the console, is the evidence.
function describeGlSnapshot(snapshot) {
  if (!snapshot) return { installed: false };
  const witness = (snapshot.frameWitnesses || []).slice(-3).map((frame) => ({
    phase: frame.phase, boundary: frame.boundary, frame: frame.frame, errors: frame.errors,
    colliding: (frame.colliding || []).map((program) => ({ program: program.name, programId: program.program, collisions: program.collisions, samplers: program.samplers })),
    programs: (frame.programs || []).map((program) => program.name || program.program).slice(0, 40),
    lastDraw: frame.lastDraw,
  }));
  return {
    installed: true, phase: snapshot.phase, modes: snapshot.mode,
    drawsChecked: snapshot.drawsChecked, errorsTotal: snapshot.errorsTotal,
    invalidDraws: snapshot.invalidDraws, errorsByMethod: snapshot.errorsByMethod,
    framesWithErrors: (snapshot.framesWithErrors || []).slice(-6),
    witnesses: (snapshot.witnesses || []).slice(-4).map((w) => ({ phase: w.phase, method: w.method, program: w.program, material: w.material, geometry: w.geometry })),
    frameWitnesses: witness,
  };
}

function formatGlSnapshot(report) {
  if (!report || !report.installed) return "observer never installed";
  const parts = [`draws=${report.drawsChecked} errors=${report.errorsTotal} refused=${report.invalidDraws}`];
  for (const frame of report.frameWitnesses || []) {
    if (!frame.colliding.length) continue;
    for (const program of frame.colliding) {
      parts.push(`${program.program || "program#" + program.programId}: ${program.collisions.map((c) => c.a + "(" + c.aType + ")+" + c.b + "(" + c.bType + ")@unit" + c.unit).join("; ")}`);
    }
  }
  return parts.join(" | ");
}

async function clickButton(page, label) {
  return page.evaluate((wanted) => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    // The accessible name is the aria-label when set (the title doors show
    // "Adventure"/"Swarm" while their core names stay "New Game"/"Continue");
    // otherwise the visible text.
    const nameOf = (x) => norm(x.getAttribute('aria-label')) || norm(x.textContent);
    const all = [...document.querySelectorAll('button')].filter(x =>
      x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden'
      && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
    const b = all.find((x) => nameOf(x) === norm(wanted))
      || all.find((x) => nameOf(x).includes(norm(wanted)))
      || all.find((x) => norm(x.textContent).includes(norm(wanted)));
    if (!b || b.disabled) return false;
    b.click();
    return true;
  }, label);
}

function playableStartupSnapshot() {
  const state = window.SF?.state;
  const render = state?.render;
  const validation = render?.loadSession?.picture.preSubmitValidation;
  return {
    mode: state?.mode,
    tick: state?.tick,
    simTime: state?.simTime,
    timeScale: state?.timeScale,
    firstPictureReady: render?.loadSession?.picture.ready ?? null,
    firstPictureHold: typeof render?.releaseOpeningPresentationHold === 'function',
    flightVeilHoldsSim: render?.loadSession?.veil?.holdsSim === true,
    worldSubmittedFrames: render?.worldSubmittedFrames ?? null,
    firstDrawSubmittedAt: render?.loadSession?.picture.firstDrawSubmittedAt ?? null,
    preSubmitOk: validation?.ok ?? null,
    preSubmitReason: validation?.reason ?? null,
    missingProgramBindings: (validation?.missingProgramBindings || [])
      .slice(0, 6).map(value => String(value).slice(0, 240)),
  };
}

async function waitForRunningFlight(page) {
  const baseline = await page.evaluate(playableStartupSnapshot);
  try {
    await page.waitForFunction(({ tick, simTime }) => {
      const state = window.SF?.state;
      return state?.mode === 'flight' && Number(state.timeScale) > 0
        && typeof state.render?.releaseOpeningPresentationHold !== 'function'
        && state.render?.loadSession?.veil?.holdsSim !== true
        && Number.isFinite(state.tick) && state.tick > tick
        && Number.isFinite(state.simTime) && state.simTime > simTime;
    }, baseline, { timeout: T(30000) });
  } catch (error) {
    const current = await page.evaluate(playableStartupSnapshot).catch(() => null);
    error.message += ` — flight simulation did not resume: ${JSON.stringify({ baseline, current })}`;
    throw error;
  }
}

async function exerciseSaveScreen(page, { protectedSession = false } = {}) {
  await page.evaluate(() => {
    const slots = () => Object.keys(localStorage).filter(key => /^sf\.(save|recovery)\./.test(key))
      .sort().map(key => [key, localStorage.getItem(key)]);
    window.__playableSave = { before: JSON.stringify(slots()), completed: [], errors: [], refused: [], attempts: 0 };
    window.SF.bus.on('game:save', payload => { if (payload?.slot === 'quick') window.__playableSave.attempts++; });
    window.SF.bus.on('save:completed', payload => {
      if (payload?.slot === 'quick' && payload.reason === 'manual') window.__playableSave.completed.push(payload);
    });
    window.SF.bus.on('save:error', payload => {
      if (payload?.slot === 'quick') window.__playableSave.errors.push(payload);
    });
    window.SF.bus.on('toast', payload => {
      if (String(payload?.text || '').includes('campaign save slots are protected')) window.__playableSave.refused.push(payload.text);
    });
  });
  await page.keyboard.press('Escape');
  const pause = page.locator('[data-screen="pause"]');
  await pause.waitFor({ state: 'visible', timeout: T(15000) });
  await pause.getByRole('button', { name: /^Save\b/ }).click();
  const saves = page.locator('[data-screen="saveLoad"]');
  await saves.waitFor({ state: 'visible', timeout: T(15000) });
  await saves.locator('.sf-slot[data-id="quick"]').click();
  const overwrite = await page.evaluate(() => !!localStorage.getItem('sf.save.quick'));
  await saves.locator('button[data-action="save"]').click();
  if (overwrite) await page.getByRole('dialog', { name: 'Overwrite save?', exact: true })
    .getByRole('button', { name: 'Overwrite', exact: true }).click();
  try {
    await page.waitForFunction(() => {
      const result = window.__playableSave;
      return result.completed.length > 0 || result.errors.length > 0 || result.refused.length > 0;
    }, null, { timeout: T(30000) });
  } catch (error) {
    const pending = await page.evaluate(() => ({ attempts: window.__playableSave.attempts,
      completed: window.__playableSave.completed.length, errors: window.__playableSave.errors,
      refused: window.__playableSave.refused, slotWritten: !!localStorage.getItem('sf.save.quick'),
      indexWritten: !!localStorage.getItem('sf.save.index'), mode: window.SF.state.mode,
      paused: window.SF.state.ui?.paused, save: window.SF.state.save,
      lane: window.SF.simLaneDiag?.() }));
    throw new Error(`Save UI receipt timed out: ${JSON.stringify(pending)} (${error.message})`);
  }
  const result = await page.evaluate(() => {
    const result = window.__playableSave;
    const after = Object.keys(localStorage).filter(key => /^sf\.(save|recovery)\./.test(key))
      .sort().map(key => [key, localStorage.getItem(key)]);
    const receipt = result.completed.at(-1);
    const index = JSON.parse(localStorage.getItem('sf.save.index') || '{}');
    return { attempts: result.attempts, saved: receipt?.ok === true && !!localStorage.getItem('sf.save.quick') && !!index.quick,
      completed: result.completed.length, errors: result.errors, refused: result.refused,
      slotsUnchanged: result.before === JSON.stringify(after) };
  });
  if (protectedSession) {
    await page.keyboard.press('Escape');
    await saves.waitFor({ state: 'hidden', timeout: T(15000) });
    await page.keyboard.press('Escape');
    await pause.waitFor({ state: 'hidden', timeout: T(15000) });
  }
  return result;
}

// Launch Swarm round 1 through the real title door (`Swarm` -> `Launch round 1`). Fails fast on
// `game:startFailed` or a visible terminal startup-failure pane instead of waiting out the full
// launch timeout.
async function launchSwarmFromMenu(page) {
  await page.evaluate(() => {
    window.__playableStart = {};
    window.__gameStartedCount = 0;
    window.SF.bus.on('game:started', () => { window.__gameStartedCount += 1; });
    window.SF.bus.on('game:loadingProgress', stage => { window.__playableStart.stage = stage; });
    window.SF.bus.on('game:startFailed', error => { window.__playableStart.error = error; });
  });
  const swarmDoor = page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first();
  await swarmDoor.waitFor({ state: 'visible', timeout: T(60000) });
  await swarmDoor.click({ timeout: T(15000) });
  const launchBtn = page.getByRole('button', { name: 'Launch round 1', exact: true });
  await launchBtn.waitFor({ state: 'visible', timeout: T(60000) });
  await launchBtn.click({ timeout: T(15000) });
  const deadline = Date.now() + T(180000);
  while (Date.now() < deadline) {
    const snap = await page.evaluate(() => {
      const st = window.SF?.state;
      const overlay = document.getElementById('boot-overlay');
      const pane = overlay && overlay.querySelector('[data-startup-failure="true"]');
      const paneVisible = !!(overlay && pane && getComputedStyle(overlay).display !== 'none'
        && getComputedStyle(pane).display !== 'none' && pane.getClientRects().length > 0);
      return {
        mode: st?.mode || null,
        runKind: st?.run?.kind || null,
        runPhase: st?.run?.phase || null,
        wave: st?.run?.wave ?? null,
        arenaId: st?.run?.arenaId || null,
        topScreen: window.SF?.ctx?.screenManager?.top?.() || null,
        startError: window.__playableStart?.error || null,
        paneError: paneVisible ? {
          stage: pane.getAttribute('data-startup-stage') || null,
          code: pane.getAttribute('data-startup-code') || null,
          detail: pane.getAttribute('data-startup-diagnostic') || String(pane.innerText || '').trim().slice(0, 240),
        } : null,
      };
    });
    if (snap.startError || snap.paneError) {
      throw new Error(`Swarm startup failed: ${JSON.stringify(snap.startError || snap.paneError)}`);
    }
    if (snap.topScreen === 'crucibleDraft') {
      await clickButton(page, 'Launch round 1')
        || await clickButton(page, 'Keep current loadout')
        || await clickButton(page, 'Continue');
    }
    if (snap.mode === 'flight' && snap.runKind === 'survival' && snap.runPhase === 'active') {
      await waitForRunningFlight(page);
      return { wave: snap.wave, arenaId: snap.arenaId };
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`Swarm round 1 did not enter active flight within ${Math.round(T(180000) / 1000)}s`);
}

// Read the player's real saves off disk (READ ONLY) and hand back the localStorage pairs the game
// expects. Filenames map 1:1 to keys: sf.save.quick.json -> 'sf.save.quick' (saveSystem.js:48).
// Only sf.save.* is taken: recovery blobs and the settings profile are not part of the load path.
function readRealSaves(slotFilter) {
  const { resolvePlayerSaveDir } = requireCjs('./lib/playerSaveStore.cjs');
  const dir = resolvePlayerSaveDir(process.env);
  const pairs = {};
  const slots = [];
  for (const file of readdirSync(dir)) {
    if (!file.startsWith('sf.save.') || !file.endsWith('.json')) continue;
    const key = file.slice(0, -'.json'.length);
    const slot = key.slice('sf.save.'.length);
    if (slot !== 'index' && slotFilter && slot !== slotFilter) continue;
    pairs[key] = readFileSync(dir + '/' + file, 'utf8');
    if (slot !== 'index') slots.push(slot);
  }
  // When one slot is requested, the index must be trimmed to it or Continue picks the newest by
  // savedAt and quietly tests a different save than the one asked for.
  if (slotFilter && pairs['sf.save.index']) {
    try {
      const idx = JSON.parse(pairs['sf.save.index']);
      pairs['sf.save.index'] = JSON.stringify(idx[slotFilter] ? { [slotFilter]: idx[slotFilter] } : idx);
    } catch (_) {}
  }
  return { dir, pairs, slots };
}

// Bring up whichever route was asked for. Everything downstream is route-agnostic on purpose:
// the assertions are the contract, and they must be identical on both routes or a green browser
// run tells you nothing about the desktop app the player actually launches.
async function openBrowserRoute() {
  server = await startServer();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  return { page, baseUrl: server.baseUrl };
}

async function openElectronRoute() {
  const { _electron: electron } = pw;
  if (!electron) throw new Error('this Playwright build has no _electron; cannot drive the desktop route');
  // Isolated evidence profile: a second NON-isolated Electron shares the player's real save
  // directory and can autosave over their game. Never point this check at the live profile.
  if (PLAYER_PROFILE) {
    const env = { ...process.env, ...playerWebRootEnv(WEB_ROOT_DIR) };
    for (const key of ['SPACEFACE_ELECTRON_TEST_MODE', 'SPACEFACE_ELECTRON_TEST_PORT',
      'SPACEFACE_ELECTRON_TEST_USER_DATA', 'SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION']) delete env[key];
    electronLaunch = { options: { args: ['.'], cwd: ROOT, timeout: T(180_000), env }, cleanup: () => true };
  } else {
    electronLaunch = createIsolatedElectronLaunch({
      root: ROOT,
      taskId: 'playable',
      timeout: T(180_000),
      baseEnv: { ...process.env, SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: '1', ...isolatedEvidencePlayerWebRootEnv(WEB_ROOT_DIR) },
    });
  }
  electronApp = await electron.launch(electronLaunch.options);
  const page = await electronApp.firstWindow({ timeout: T(180_000) });
  // Electron's CSP blocks Playwright's default injected polling, so waitForFunction never
  // resolves without it. That timeout would look exactly like a game hang and be a harness bug.
  installCspSafePlaywrightPolling(page);
  // Foreground the window. A backgrounded Chromium throttles timers and rAF, which can blow an
  // asset-preload budget and look exactly like a real load failure -- the harness must not
  // manufacture the bug it is hunting.
  try {
    const bw = await electronApp.browserWindow(page);
    await bw.evaluate((win) => { win.show(); win.focus(); if (win.moveTop) win.moveTop(); });
  } catch (_) {}
  await page.waitForLoadState('domcontentloaded', { timeout: T(180_000) });
  if (!PLAYER_PROFILE) assertIsolatedElectronRootUrl(page.url());
  return { page, baseUrl: new URL(page.url()).origin + '/' };
}

if (ELECTRON && SIM_LANE_ARG) {
  console.error('  --sim-lane cannot run on the Electron route: the isolated root URL must be query-free.');
  console.error('  Run the browser lane: node scripts/check-game-playable.mjs --sim-lane ' + SIM_LANE_ARG);
  process.exit(2);
}

try {
  console.log('\nSpaceFace — playable check' + (SIM_LANE_ARG ? ` (simLane=${SIM_LANE_ARG})` : '') + ` (web root: ${WEB_ROOT_LABEL})` + '\n');
  const opened = ELECTRON ? await openElectronRoute() : await openBrowserRoute();
  const page = opened.page;
  routeBaseUrl = opened.baseUrl;
  if (GL_ERRORS) {
    // Installed before the page's first script: the observer sees the boot artwork's context and
    // the game's from the first draw. `frame` drains once per render (cheap); `perdraw` queries
    // around every draw and names the exact one.
    await page.addInitScript({ content: `(${installGlDrawErrorObserver.toString()})({ mode: '${GL_MODE}' });` });
    console.log(`  note   --gl-errors observes every WebGL draw (${GL_MODE} mode); refused draws print their program and samplers`);
  }
  page.on('pageerror', (err) => pageErrors.push(`[${phase}] ${String(err && err.message || err)}`));
  page.on('console', (m) => {
    // "Failed to load resource: 404" with no URL is not actionable, and the console event does not
    // carry one. The response listener below does, so drop the useless twin.
    if (m.type() !== 'error') return;
    const text = m.text();
    if (/Failed to load resource/i.test(text)) return;
    if (/THREE\.WebGLProgram: Shader Error|VALIDATE_STATUS\s+false|ERROR: 0:\d+:/i.test(text)) shaderErrors.push(`[${phase}] ` + text.slice(0, 400));
    // Chromium aborts embedded GLB image requests when this harness deliberately destroys the
    // outgoing document. GLTFLoader logs those navigation cancellations before rejecting them;
    // the request listener below retains the matching ERR_ABORTED receipt. They are not errors in
    // the replacement game instance and must not contaminate its CLEAN result.
    if (isExpectedNavigationTextureAbort(text, phase)) return;
    pageErrors.push(`[${phase}] console.error: ` + text.slice(0, VERBOSE ? 4000 : 300));
  });
  // Warnings carry the diagnosis for asset-preload failures ("authored part library was not
  // preloaded", KTX2/decoder complaints). They are not failures, but without them a preload timeout
  // is a symptom with no cause attached.
  page.on('console', (m) => {
    if (m.type() !== 'warning') return;
    const t = m.text();
    // A WebGL driver refusal is a dropped draw, not a performance note. Chromium emits it as a
    // console WARNING ("GL_INVALID_OPERATION: glDrawArrays: Two textures of different types use
    // the same sampler location"), so the old diagnostics-only path let a mesh quietly vanish
    // from a green run. Attribute the program with scripts/probe-gl-draw-errors.mjs; fail here.
    if (/\bGL_INVALID_[A-Z0-9_]+\b/.test(t)) {
      pageErrors.push(`[${phase}] console.warning: ` + t.slice(0, VERBOSE ? 4000 : 400));
      diagnostics.push('GL ERROR: ' + t.slice(0, 300));
      // The warning names neither the program nor the material. Say how to get them.
      if (!GL_ERRORS) diagnostics.push('GL DRAW rerun with --gl-errors to name the program, its sampler units and the material');
      if (GL_ERRORS) {
        glRingWork.push(page.evaluate(() => window.__SF_GL_DRAW_ERRORS__?.snapshot?.() ?? null)
          .then((snapshot) => {
            const report = describeGlSnapshot(snapshot);
            console.log(`  GL DRAW ${phase}: ` + formatGlSnapshot(report));
            try {
              const out = GL_OUT || `.devshots/gl-draw-errors/playable-${Date.now()}/playable-${phase}.json`;
              mkdirSync(dirname(out), { recursive: true });
              writeFileSync(out, JSON.stringify({ phase, at: new Date().toISOString(), report, snapshot }, null, 1));
              console.log('  GL DRAW written to ' + out);
            } catch (error) { console.log('  GL DRAW could not write its snapshot: ' + error.message); }
          })
          .catch(() => null));
      }
      return;
    }
    const isWholeShipLoaderMiss = /Loaded whole-ship hull records:|did not pass the live authored-asset loader|release mode requires \S*wholeships\//i.test(t);
    const isAuthoredFailClosed = /authored composition failed; no substitute visual published/i.test(t);
    // Fail only the missing-required-whole-ship class. Other fail-closed authored errors stay
    // diagnostics so a pipeline-admission stall cannot masquerade as this hull-record bug.
    if (isWholeShipLoaderMiss || isAuthoredFailClosed) {
      consoleWarningWork.push((async () => {
        let full = t;
        try {
          const parts = [];
          for (const arg of m.args()) {
            parts.push(await arg.evaluate((value) => (
              value instanceof Error ? value.message : String(value)
            )));
          }
          if (parts.length) full = parts.join('\n');
        } catch (_) { /* truncated Playwright text is still enough to classify the warning */ }
        const wholeShipMiss = /Loaded whole-ship hull records:|did not pass the live authored-asset loader|release mode requires \S*wholeships\//i.test(full);
        if (wholeShipMiss) {
          invisibleAuthoredShips.push(full);
          diagnostics.push('INVISIBLE SHIP: ' + full);
        } else {
          diagnostics.push('warn: ' + full.slice(0, 260));
        }
      })());
      return;
    }
    if (/authored|part library|asset|ktx|basis|decoder|preload|GPU|WebGL/i.test(t)) diagnostics.push('warn: ' + t.slice(0, 260));
  });
  page.on('response', (res) => {
    if (res.status() >= 400) missingAssets.push('[' + phase + '] ' + res.status() + ' ' + res.url().replace(routeBaseUrl, '/'));
  });
  page.on('requestfailed', (req) => {
    const f = req.failure();
    missingAssets.push('[' + phase + '] ' + ((f && f.errorText) || 'failed') + ' ' + req.url().replace(routeBaseUrl, '/'));
  });

  // ── 1. BOOT ────────────────────────────────────────────────────────────────────────────────
  // Freezing here is the owner-reported "stuck on the loading screen". A timeout IS the finding.
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
  if (REAL_SAVES) {
    const real = readRealSaves(SLOT_ARG);
    const versions = {};
    for (const [k, v] of Object.entries(real.pairs)) {
      if (k === 'sf.save.index') continue;
      try { versions[k.slice(8)] = (JSON.parse(v).meta || {}).version ?? (JSON.parse(v).version ?? '?'); } catch (_) { versions[k.slice(8)] = 'unparseable'; }
    }
    // addInitScript alone is not enough on the desktop route: Electron hands back a page that has
    // ALREADY loaded, and init scripts only apply to later navigations. Write the keys directly
    // into the live page as well, then reload so the menu re-reads the save index.
    await page.addInitScript((pairs) => {
      try { for (const [k, v] of Object.entries(pairs)) localStorage.setItem(k, v); } catch (_) {}
    }, real.pairs);
    const wrote = await page.evaluate((pairs) => {
      try {
        for (const [k, v] of Object.entries(pairs)) localStorage.setItem(k, v);
        return Object.keys(pairs).filter((k) => localStorage.getItem(k)).length;
      } catch (err) { return 'error: ' + err.message; }
    }, real.pairs);
    console.log('  localStorage keys written: ' + wrote + ' of ' + Object.keys(real.pairs).length);
    phase = 'harness-reload';
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: T(60000) });
    phase = 'menu';
    console.log('  real saves injected from ' + real.dir);
    console.log('  slots: ' + real.slots.join(', ') + '   versions: ' + JSON.stringify(versions));
    report_realSaves = { dir: real.dir, slots: real.slots, versions };
  }
  if (!ELECTRON) {
    // Transport budget, not an assertion: DCL waits on the whole ~1200-request static module
    // graph. Measured 14s on a quiet box, 110s+ while the ladder's own parallel checks saturate
    // the CPU (per-request wall time then starves in the renderer, not the network — the server
    // answers a 1.4MB file in 170ms while the box is pinned). 180s matches the budget this file
    // already grants the desktop route's waitForLoadState below; a real hang still fails here.
    await page.goto(routeBaseUrl + SIM_LANE_QUERY, { waitUntil: 'domcontentloaded', timeout: T(180_000) });
  } else {
    // The desktop route boots itself and may raise the cinematic splash, which swallows a scripted
    // .click(). A real key press is the only thing that dismisses it.
    const splash = page.locator('#cinematic-splash');
    if (await splash.isVisible().catch(() => false)) {
      await page.keyboard.press('Space');
      await splash.waitFor({ state: 'hidden', timeout: T(8000) }).catch(() => {});
    }
  }
  let bootOk = true;
  const menuWaitStarted = Date.now();
  try {
    await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: T(60000) });
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-screen="mainMenu"]');
      return el && getComputedStyle(el).display !== 'none';
    }, null, { timeout: T(60000) });
    record('BOOT', true, `main menu reached after ${((Date.now() - menuWaitStarted) / 1000).toFixed(1)}s`);
    if (GL_ERRORS) {
      // The menu's own draws are the before picture: what the observer has seen so far, refused
      // draws included. The launch/flight phases append to the same counters.
      const atMenu = describeGlSnapshot(await page.evaluate(() => window.__SF_GL_DRAW_ERRORS__?.snapshot?.() ?? null).catch(() => null));
      console.log('  GL DRAW at menu: ' + formatGlSnapshot(atMenu));
    }
  } catch (err) {
    bootOk = false;
    const stuck = await page.evaluate(() => ({
      sf: !!window.SF,
      overlay: (() => { const o = document.getElementById('boot-overlay') || document.querySelector('.sf-loading, #sf-loading'); return o ? getComputedStyle(o).display : '(none found)'; })(),
      screens: [...document.querySelectorAll('[data-screen]')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.dataset.screen),
    })).catch(() => null);
    record('BOOT', false, `never reached the main menu within its ${Math.round(T(60000) / 1000)}s readiness budget — ${JSON.stringify(stuck)}`);
  }

  // ── 2. LAUNCH ──────────────────────────────────────────────────────────────────────────────
  phase = 'launch';
  let inFlight = false;
  if (bootOk) {
    try {
      await page.evaluate(() => {
        window.__playableStart = {};
        // Stage-9 remediation proof: exactly-once game:started on the main bus.
        // The worker lane generates the receipt inside the worker — a count>1
        // means a duplicated replay/emit, 0 on a new game means the receipt
        // never bridged back to main-side subscribers.
        window.__gameStartedCount = 0;
        window.__playableRacingSession = false;
        window.SF.bus.on('game:new', opts => { window.__playableRacingSession = opts?.racingSession === true; });
        window.SF.bus.on('game:started', () => { window.__gameStartedCount += 1; });
        window.SF.bus.on('game:loadingProgress', stage => { window.__playableStart.stage = stage; });
        window.SF.bus.on('game:startFailed', error => { window.__playableStart.error = error; });
      });
      if (SWARM) {
        const swarm = await launchSwarmFromMenu(page);
        inFlight = true;
        phase = 'flight';
        record('LAUNCH', true, `Swarm door entered round ${swarm.wave ?? 1} flight${swarm.arenaId ? ` (${swarm.arenaId})` : ''} and simulation advanced`);
      } else {
        if (REAL_SAVES) {
          // Straight onto the load path — this is what the player was doing when it broke.
          if (!(await clickButton(page, 'Continue'))) throw new Error('Continue button absent or disabled with real saves present');
        } else if (PHYSICS_VENUE) {
          if (!['gallery', 'league'].includes(PHYSICS_VENUE)) throw new Error('unknown physics venue');
          await pressTitleAction(page, 'physics', { timeout: T(60000) });
          await page.locator('[data-screen="physicsVenues"] .race-board-course')
            .nth(PHYSICS_VENUE === 'gallery' ? 0 : 1)
            .locator('.race-board-launch').first().click();
          // RC-41: the menu launch asks nothing; a live-flight launch still confirms.
          try {
            await page.getByRole('dialog', { name: 'Leave this flight for a challenge?', exact: true })
              .getByRole('button', { name: 'Launch', exact: true }).click({ timeout: T(3000) });
          } catch {}
        } else if (CIRCUIT) {
          await pressTitleAction(page, 'circuits', { timeout: T(60000) });
          await page.getByRole('combobox', { name: 'Circuit ship', exact: true }).selectOption('starter_wasp');
          await page.getByRole('combobox', { name: 'Circuit drive', exact: true }).selectOption('sprint');
          await page.getByRole('button', { name: 'Practice: overhead', exact: true }).click();
          await page.locator('.race-board-launch').first().click();
          await page.getByRole('button', { name: 'Launch circuit', exact: true }).click();
        } else {
          if (!(await clickButton(page, 'New Game'))) throw new Error('no New Game button');
          await page.waitForTimeout(400);
          if (!(await clickButton(page, 'Launch'))) throw new Error('no Launch button');
        }
        await page.waitForFunction(() => {
          const st = window.SF.state;
          return (st && st.mode === 'flight') || !!window.__playableStart?.error;
        }, null, { timeout: T(180000) });
        const startError = await page.evaluate(() => window.__playableStart?.error || null);
        if (startError) throw new Error(`game:startFailed: ${JSON.stringify(startError)}`);
        // Flight mode precedes the first-picture hold releasing and the worker tick loop
        // rearming. Keys sent inside that window are swallowed without a simulation step.
        await waitForRunningFlight(page);
        inFlight = true;
        phase = 'flight';
        record('LAUNCH', true, 'flight mode entered and simulation advanced');
      }
      if (PHYSICS_VENUE) {
        await page.waitForFunction(kind => window.SF.state.physicsVenuePublic?.active
          && window.SF.state.physicsVenuePublic.kind === kind, PHYSICS_VENUE, { timeout: T(15000) });
        const venue = await page.evaluate(() => {
          const st = window.SF.state;
          return { view: st.physicsVenuePublic,
            ownedBodies: st.entityList.filter(entity => entity.alive !== false && entity.data?.physicsVenueId).length,
            inputOwner: st.physicsVenuePublic?.kind };
        });
        record('PHYSICS', venue.ownedBodies > 0 && !!venue.view.instruction,
          `public ${venue.inputOwner} flight: ${venue.ownedBodies} real bodies; ${venue.view.title}`);
      }
    } catch (err) {
      const detail = await page.evaluate(async (verbose) => {
        const state = window.SF?.state;
        const detail = {
          mode: state?.mode,
          tick: state?.tick,
          simTime: state?.simTime,
          timeScale: state?.timeScale,
          firstPictureHold: typeof state?.render?.releaseOpeningPresentationHold === 'function',
          firstPictureReady: state?.render?.loadSession?.picture.ready ?? null,
          worldSubmittedFrames: state?.render?.worldSubmittedFrames ?? null,
          missingProgramBindings: (state?.render?.loadSession?.picture.preSubmitValidation?.missingProgramBindings || [])
            .slice(0, 6).map(value => String(value).slice(0, 240)),
          start: window.__playableStart,
          screens: [...document.querySelectorAll('[data-screen]')]
            .filter(e => getComputedStyle(e).display !== 'none').map(e => e.dataset.screen),
          lane: window.SF?.simLaneDiag?.() || window.SF?.laneDiag || null,
        };
        if (!verbose || !state) return detail;
        const { authoredCriticalVisualReadiness, describeAuthoredUpgradeQueue } =
          await import('/src/render/partsLibrary.js');
        detail.readiness = authoredCriticalVisualReadiness(state);
        const scene = state.render?.scene;
        detail.queue = describeAuthoredUpgradeQueue(scene);
        detail.jobs = scene?.userData?.authoredUpgradeDiagnostics?.jobs || [];
        detail.critical = [detail.readiness.playerId, detail.readiness.startingHubId]
          .map((id) => {
            const entity = state.entities.get(id);
            const data = entity?.mesh?.userData || {};
            return { id, name: entity?.mesh?.name,
              status: data.authoredAssetState, failure: data.authoredFailureReason,
              readmission: data.authoredReadmissionReason, phase: data.authoredPreparePhase,
              upgrading: !!data.authoredUpgradePromise };
          });
        return detail;
      }, VERBOSE).catch(() => null);
      record('LAUNCH', false, `never entered flight — ${err.message} — ${JSON.stringify(detail)}`);
    }
  } else {
    record('LAUNCH', false, 'skipped (boot failed)');
  }

  // Hoisted so the SAME assertions can run twice: once on a New Game, and again after a real
  // save/load round trip. New Game was the only path anything tested, and the reported failure
  // was on a loaded save — a frame with no onboarding card and no mission tracker.
  async function assertPlayable(page, tag = '', { skipLaneFwd = false } = {}) {
    // ── 3. PILOT ─────────────────────────────────────────────────────────────────────────────
    // The owner's broken frame showed ENGY/DRIVE/HEAT/FUEL all 0 and WPN "—". That is not a HUD
    // bug; it is a player entity that was created without its data. Assert the data, not the HUD.
    const pilot = await page.evaluate(() => {
      const st = window.SF.state;
      const p = st.entities.get(st.playerId);
      if (!p) return { missing: true };
      const d = p.data || {};
      return {
        missing: false,
        hasData: !!p.data,
        hull: p.hull, hullMax: p.hullMax,
        shieldMax: p.shieldMax,
        weapons: Array.isArray(d.weapons) ? d.weapons.length : null,
        fuel: d.fuel != null ? d.fuel : (p.fuel != null ? p.fuel : null),
        defId: d.defId || d.shipId || null,
        alive: !!p.alive,
      };
    });
    const pilotOk = !pilot.missing && pilot.hasData && pilot.hullMax > 0 && pilot.weapons > 0 && pilot.alive;
    record('PILOT' + tag, pilotOk, pilotOk
      ? `${pilot.defId} · hull ${Math.round(pilot.hull)}/${pilot.hullMax} · ${pilot.weapons} weapon(s)`
      : `player entity is not a flyable ship — ${JSON.stringify(pilot)}`);

    // ── 4. HULL ──────────────────────────────────────────────────────────────────────────────
    // renderer.js links an entity to its 3D object via `e.mesh` / `e.view.root`. No mesh, or a
    // mesh with nothing renderable under it, is the "ship is invisible, only the plume shows"
    // symptom exactly.
    const hull = await page.evaluate(() => {
      const st = window.SF.state;
      const p = st.entities.get(st.playerId);
      if (!p) return { noPlayer: true };
      const root = p.mesh || (p.view && p.view.root) || null;
      if (!root) return { noRoot: true };
      let meshCount = 0, visibleMeshes = 0, inScene = false;
      root.traverse((o) => {
        if (o.isMesh) { meshCount++; if (o.visible) visibleMeshes++; }
      });
      for (let n = root; n; n = n.parent) if (n.isScene) { inScene = true; break; }
      return { noPlayer: false, noRoot: false, meshCount, visibleMeshes, inScene, rootVisible: !!root.visible };
    });
    const hullOk = !hull.noPlayer && !hull.noRoot && hull.inScene && hull.visibleMeshes > 0 && hull.rootVisible;
    record('HULL' + tag, hullOk, hullOk
      ? `ship mesh attached to the scene (${hull.visibleMeshes}/${hull.meshCount} visible)`
      : `the player's ship is NOT rendering — ${JSON.stringify(hull)}`);

    // ── 5. WORLD ─────────────────────────────────────────────────────────────────────────────
    const world = await page.evaluate(() => {
      const st = window.SF.state;
      let ships = 0, rocks = 0, stations = 0, total = 0;
      for (const e of st.entities.values()) {
        if (!e || !e.alive || e.id === st.playerId) continue;
        total++;
        if (e.type === 'ship') ships++;
        else if (e.type === 'asteroid') rocks++;
        else if (e.type === 'station') stations++;
      }
      return { total, ships, rocks, stations };
    });
    const worldOk = world.total > 0 && (world.ships + world.rocks + world.stations) > 0;
    record('WORLD' + tag, worldOk, worldOk
      ? `${world.total} entities (${world.ships} ships, ${world.rocks} rocks, ${world.stations} stations)`
      : `the sector is empty — ${JSON.stringify(world)}`);

    // ── 6. CONTROLS ──────────────────────────────────────────────────────────────────────────
    // Real key events through the real input layer. The owner's report was "the controls do
    // nothing", which no module-level test can see: input, sim and entity all have to agree.
    const control = await page.evaluate(() => {
      const st = window.SF.state;
      const p = st.entities.get(st.playerId);
      const v = p && p.vel ? p.vel : { x: 0, z: 0 };
      return { speed: Math.hypot(v.x || 0, v.z || 0), x: p ? p.pos.x : null, z: p ? p.pos.z : null,
        tick: st.tick, simTime: st.simTime, timeScale: st.timeScale,
        firstPictureHold: typeof st.render?.releaseOpeningPresentationHold === 'function' };
    });
    await page.mouse.move(720, 450);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1600);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => {
      const st = window.SF.state;
      const p = st.entities.get(st.playerId);
      const v = p && p.vel ? p.vel : { x: 0, z: 0 };
      return { speed: Math.hypot(v.x || 0, v.z || 0), x: p ? p.pos.x : null, z: p ? p.pos.z : null,
        tick: st.tick, simTime: st.simTime, timeScale: st.timeScale,
        firstPictureHold: typeof st.render?.releaseOpeningPresentationHold === 'function' };
    });
    const moved = Math.hypot((after.x ?? 0) - (control.x ?? 0), (after.z ?? 0) - (control.z ?? 0));
    // Either the ship gained speed or it physically moved. Both are proof input reached the sim;
    // requiring only one of them would be defeated by a governor that caps speed at a constant.
    const controlsOk = after.speed > control.speed + 0.5 || moved > 1;
    record('CONTROLS' + tag, controlsOk, controlsOk
      ? `thrust responded (speed ${control.speed.toFixed(1)} -> ${after.speed.toFixed(1)}, moved ${moved.toFixed(1)} wu)`
      : `holding thrust for 1.6s did NOTHING (speed ${control.speed.toFixed(2)} -> ${after.speed.toFixed(2)}, moved ${moved.toFixed(2)} wu)`);
    if (!controlsOk && VERBOSE) {
      const startup = await page.evaluate(playableStartupSnapshot).catch(() => null);
      diagnostics.push(`controls${tag} startup: ${JSON.stringify({ before: control, after, startup })}`);
    }

    // ── 6b. LANE-FWD (worker lane only) ──────────────────────────────────────────────────────
    // Stage 9: the main→sim bus forward set is census-driven (~108 types). Emitting on the
    // main-side bus must reach worker subscribers: a pos-typed ui:setCourse lands a mirrored
    // nav.waypoint and the worker's own nav:waypoint receipt bridges back; settings:changed
    // drives _writeProfileSettings in the worker whose localStorage write rides the storageOps
    // relay; a sector-typed setCourse + nav:engageRoute exercises the route executor.
    // Keyed off the live lane (simLaneDiag installs only under the worker runtime), so the
    // Stage-E default flip keeps this gate armed on bare runs too.
    const laneLive = await page.evaluate(() =>
      !!(window.SF && typeof window.SF.simLaneDiag === 'function'));
    if (!skipLaneFwd && (SIM_LANE_ARG === 'worker' || laneLive)) {
      try {
        await page.evaluate(() => {
          window.__laneFwdReceipts = { waypoint: 0, probe: 0, denied: 0, routeResponses: [], awaitingRoute: false };
          // The bridged nav:waypoint replay carries the worker's own emit; the
          // tracked mission re-owns nav.waypoint each tick, so match OUR emit by
          // reason+pos on the receipt rather than on state.nav.waypoint.
          window.SF.bus.on('nav:waypoint', (w) => {
            window.__laneFwdReceipts.waypoint++;
            if (w && w.reason === 'laneFwdCheck') window.__laneFwdReceipts.probe++;
          });
          window.SF.bus.on('nav:routeExecutorDenied', payload => {
            if (window.__laneFwdReceipts.awaitingRoute && payload?.reason) window.__laneFwdReceipts.denied++;
          });
          window.SF.bus.on('nav:routeExecutor', payload => {
            if (window.__laneFwdReceipts.awaitingRoute) window.__laneFwdReceipts.routeResponses.push(payload);
          });
          const st = window.SF.state;
          const p = st.entities.get(st.playerId);
          const pos = { x: (p ? p.pos.x : 0) + 4000, y: 0, z: (p ? p.pos.z : 0) + 4000 };
          window.SF.bus.emit('ui:setCourse', { pos, label: 'LANEPROBE', reason: 'laneFwdCheck' });
        });
        // The receipt bridges back in about 70 ms on a quiet machine; under load (five agents, a busy
        // GPU) it has taken longer than a fixed 900 ms. Wait for it, up to 6 s, then go on either way.
        await page.waitForFunction(() => window.__laneFwdReceipts.probe > 0, null, { timeout: T(6000) }).catch(() => {});
        await page.waitForTimeout(300);
        const fwd = await page.evaluate(() => {
          const st = window.SF.state;
          const wp = st.nav && st.nav.waypoint;
          // settings:changed -> worker saveSystem._writeProfileSettings -> storageOps relay.
          window.SF.bus.emit('settings:changed', { section: 'playable', key: 'laneProbe' });
          const sid = st.world && st.world.currentSectorId;
          const sector = sid && st.world.sectors && st.world.sectors[sid];
          const hop = sector && Array.isArray(sector.neighbors)
            ? sector.neighbors.find((n) => st.world.discovery && st.world.discovery[n] && st.world.discovery[n].discovered)
            : null;
          return {
            waypointLabel: wp && wp.label,
            waypointReceipts: window.__laneFwdReceipts.waypoint,
            probeReceipts: window.__laneFwdReceipts.probe,
            hopSectorId: hop || null,
          };
        });
        await page.waitForTimeout(900);
        const fwd2 = await page.evaluate((hop) => {
          const st = window.SF.state;
          const profile = localStorage.getItem('sf.settings.profile.v1');
          let route = null;
          if (hop) {
            window.SF.bus.emit('ui:setCourse', { sectorId: hop, reason: 'laneFwdCheck' });
          }
          return { profileWritten: !!profile, hop };
        }, fwd.hopSectorId);
        await page.waitForTimeout(900);
        const fwd3 = await page.evaluate(() => {
          const st = window.SF.state;
          const route = st.nav && st.nav.route;
          let engaged = null;
          if (route && Array.isArray(route.legs) && route.legs.length) {
            window.__laneFwdReceipts.awaitingRoute = true;
            window.__laneFwdReceipts.routeResponses.length = 0;
            window.__laneFwdReceipts.denied = 0;
            window.SF.bus.emit('nav:engageRoute', {});
            engaged = 'sent';
          } else {
            engaged = 'no-route';
          }
          return { hasRoute: !!engaged && engaged === 'sent', engaged };
        });
        await page.waitForTimeout(900);
        const fwd4 = await page.evaluate(async () => {
          const st = window.SF.state;
          const diag = (window.SF.simLaneDiag && window.SF.simLaneDiag()) || {};
          // Worker-side ground truth: how many times the worker emitted
          // game:started (staged by newGameBoot, consumed at the post-boot
          // 'flight' apply). 1 = receipt fired once; 0 = never; >1 = duplicate.
          let workerGameStarted = null;
          try {
            const probe = window.SF.laneRpc && await window.SF.laneRpc('probeState', {});
            workerGameStarted = probe && probe.result ? probe.result.gameStartedEmits : null;
          } catch (_) { workerGameStarted = null; }
          return {
            executor: window.__laneFwdReceipts.routeResponses.some(response =>
              ['engaged', 'resumed'].includes(response?.transition))
              && ((st.nav?.executor?.engaged === true
                && ['acquiring', 'transiting', 'approaching'].includes(st.nav.executor.status))
                || window.__laneFwdReceipts.routeResponses.some(response =>
                  ['interrupted', 'arrived'].includes(response?.transition) && !!response.reason)),
            executorStatus: st.nav?.executor?.status, executorInterruptReason: st.nav?.executor?.interruptReason,
            routeResponses: window.__laneFwdReceipts.routeResponses,
            denied: window.__laneFwdReceipts.denied,
            unforwarded: diag.unforwardedEmitCount ?? null,
            unforwardedTypes: diag.unforwardedEmitTypes || null,
            gameStartedMain: window.__gameStartedCount,
            gameStartedWorker: workerGameStarted,
          };
        });
        // ui:setCourse crossed the lane iff the worker's own nav:waypoint receipt
        // (marked by our reason) bridged back — tracked missions legitimately
        // re-own state.nav.waypoint every tick, so the receipt is the proof.
        const courseOk = fwd.probeReceipts > 0 && fwd.waypointReceipts > 0;
        const settingsOk = fwd2.profileWritten === true;
        const routeOk = fwd3.engaged === 'no-route'
          || fwd4.executor === true || fwd4.denied > 0;
        const unforwardedForProbe = fwd4.unforwardedTypes
          ? ['ui:setCourse', 'settings:changed', 'nav:engageRoute'].filter((t) => t in fwd4.unforwardedTypes)
          : [];
        // Stage-9 remediation gates:
        //  (a) unforwardedEmitCount === 0 — an emit whose type escapes BOTH the
        //      forward set and KNOWN_UNFORWARDED fails loudly instead of
        //      dead-ending at the lane boundary.
        //  (b) game:started exactly once on BOTH lanes — the worker emits the
        //      receipt once post-boot (gameStartedWorker === 1 after a new
        //      game, === 0 after a save restore / ~LOAD pass) and its bridged
        //      replay fires main-side subscribers exactly once (never duplicated).
        const expectWorkerStarted = tag === '~LOAD' || REAL_SAVES ? 0 : 1;
        const coverageOk = fwd4.unforwarded === 0;
        const startedOk = fwd4.gameStartedWorker === expectWorkerStarted
          && fwd4.gameStartedMain === expectWorkerStarted;
        const ok = courseOk && settingsOk && routeOk && unforwardedForProbe.length === 0
          && coverageOk && startedOk;
        record('LANE-FWD' + tag, ok, ok
          ? `ui:setCourse -> nav.waypoint (${fwd.waypointReceipts} receipt), settings:changed -> profile write, engage=${fwd3.engaged}${fwd4.executor ? '/executor' : fwd4.denied ? '/denied' : ''}, unfwd=0, game:started=${fwd4.gameStartedWorker}/w+${fwd4.gameStartedMain}/m`
          : `waypoint=${JSON.stringify(fwd.waypointLabel)} receipts=${fwd.waypointReceipts} probeReceipts=${fwd.probeReceipts} profile=${fwd2.profileWritten} route=${fwd3.engaged} exec=${fwd4.executor} status=${fwd4.executorStatus} reason=${fwd4.executorInterruptReason} responses=${JSON.stringify(fwd4.routeResponses)} denied=${fwd4.denied} unfwd=${fwd4.unforwarded}/${JSON.stringify(unforwardedForProbe)} types=${JSON.stringify(fwd4.unforwardedTypes)} started w=${fwd4.gameStartedWorker} m=${fwd4.gameStartedMain}`);
      } catch (err) {
        record('LANE-FWD' + tag, false, 'forwarded-surface exercise threw: ' + err.message);
      } finally {
        if (CIRCUIT) {
          // The exercise intentionally leaves the circuit for an inter-sector course.
          // Return control through the public owner before the remaining Circuit checks.
          await page.evaluate(() => window.SF.bus.emit('nav:abortRoute', { reason: 'laneFwdCheckComplete' }));
          await page.waitForFunction(() => window.SF.state.nav?.executor?.engaged !== true
            && window.SF.state.nav?.autopilot?.active !== true, null, { timeout: T(15000) });
        }
      }
    }
  }

  if (inFlight) {
    if (CIRCUIT) {
      const circuit = await page.evaluate(() => {
        const st = window.SF.state, ship = st.player.ownedShips[st.player.activeShipIndex || 0];
        const race = st.missions.active.find(m => m.status === 'active' && m.params?.racingContractId);
        return { hull:ship?.defId, sprint:ship?.fittings?.includes('mod_engine_sprint_m'),
          course:race?.params?.courseId, view:st.settings.gameplay.steeringView,
          temporarySession:window.__playableRacingSession === true,
          onboardingActive:!!st.onboarding?.active, tutorialWaypoint:!!st.nav?.waypoint?.onboarding,
          tutorialActors:[...st.entities.values()].filter(e => e.alive !== false
            && (e.data?.onboarding || e.data?.onboardingTraining || e.data?.rescue)).length };
      });
      record('CIRCUIT', circuit.hull === 'ship_wasp' && circuit.sprint
        && circuit.course === 'circuit_helios_belt' && circuit.view === 'racing' && circuit.temporarySession
        && !circuit.onboardingActive && !circuit.tutorialWaypoint && circuit.tutorialActors === 0,
      JSON.stringify(circuit));
      // The race deliberately suppresses propulsion during its simulation-clock countdown.
      // Wait for the actual release before asking whether flight controls work.
      await page.waitForFunction(() => {
        const st = window.SF.state;
        return st.missions.active.every(m => m.status !== 'active' || !m.params?.racingContractId
          || !Number.isFinite(m.params.gridUntilSimS) || st.simTime >= m.params.gridUntilSimS);
      }, null, { timeout: T(60000) });
      // Observe the physical pack at its starting course, before LANE-FWD deliberately
      // engages off-course navigation and the camera's normal culling hides those rivals.
      try {
        await page.waitForFunction(() => {
          const rivals = [...window.SF.state.entities.values()].filter(e => e.data?.raceOpponent);
          return rivals.length === 2 && rivals.every(e => e.mesh?.parent && e.mesh.visible
            && Math.hypot(e.vel?.x || 0, e.vel?.z || 0) > 1);
        }, null, { timeout: T(60000) });
        const pack = await page.evaluate(() => {
          const st = window.SF.state;
          const race = st.missions.active.find(m => m.status === 'active' && m.params?.racingContractId);
          return { mode: race?.params.raceMode, entrants: race?.params.raceEntrants,
            anchors: [...st.entities.values()].filter(e => e.data?.raceSetPiece?.kind === 'anchor'
              && e.alive !== false && e.collides !== false).length,
            rivals: [...st.entities.values()].filter(e => e.data?.raceOpponent).map(e => ({
              name: e.data.name, speed: Math.hypot(e.vel?.x || 0, e.vel?.z || 0),
              assetState: e.mesh?.userData?.authoredAssetState, visible: !!e.mesh?.visible,
              renderedMeshes: (() => { let n = 0; e.mesh?.traverse(o => { if (o.isMesh && o.visible) n++; }); return n; })(),
            })) };
        });
        record('RIVALS', pack.mode === 'race' && pack.entrants === 3 && pack.rivals.length === 2 && pack.anchors === 2
          && pack.rivals.every(rival => rival.visible && rival.renderedMeshes > 0 && rival.speed > 1), JSON.stringify(pack));
      } catch (error) { record('RIVALS', false, error.message); }
    }
    await assertPlayable(page, '', { skipLaneFwd: SWARM });
    if (PHYSICS_VENUE) {
      try {
        await page.waitForFunction(() => {
          const rows = window.SF.state.entityList.filter(entity => entity.alive !== false && entity.data?.physicsVenueId);
          return rows.length > 0 && rows.every(entity => entity.mesh?.parent && entity.mesh.visible);
        }, null, { timeout: T(60000) });
        const bodies = await page.evaluate(() => window.SF.state.entityList
          .filter(entity => entity.alive !== false && entity.data?.physicsVenueId)
          .map(entity => ({ id: entity.id, key: entity.data.physicsVenueKey, mass: entity.mass,
            meshes: (() => { let count = 0; entity.mesh.traverse(node => { if (node.isMesh && node.visible) count++; }); return count; })() })));
        record('PHYSICS-RENDER', bodies.every(body => body.meshes > 0), `${bodies.length} venue bodies mounted: ${JSON.stringify(bodies)}`);
        await page.evaluate(kind => {
          window.__venueRetryReceipts = 0;
          window.SF.bus.on(`${kind === 'gallery' ? 'orbital-gallery' : 'kinetic-league'}:started`, () => { window.__venueRetryReceipts++; });
        }, PHYSICS_VENUE);
        await page.locator('#physics-venue-instrument').getByRole('button', { name: 'Retry', exact: true }).click();
        await page.waitForFunction(() => window.__venueRetryReceipts > 0 && window.SF.state.physicsVenuePublic?.active,
          null, { timeout: T(15000) });
        record('PHYSICS-RETRY', true, 'HUD Retry received a fresh authoritative started receipt');
        await page.locator('#physics-venue-instrument').getByRole('button', { name: 'Leave event', exact: true }).click();
        await page.waitForFunction(() => window.SF.state.physicsVenuePublic?.active === false
          && !window.SF.state.entityList.some(entity => entity.alive !== false && entity.data?.physicsVenueId),
        null, { timeout: T(15000) });
        record('PHYSICS-LEAVE', true, 'HUD Leave reached worker and removed owned venue bodies');
      } catch (error) {
        record('PHYSICS-LIFECYCLE', false, error.message);
      }
    }
    if (CIRCUIT) {
      try {
        const refusal = await exerciseSaveScreen(page, { protectedSession: true });
        record('CIRCUIT-SAVE', refusal.attempts > 0 && refusal.refused.length > 0
          && refusal.completed === 0 && !refusal.saved && refusal.errors.length === 0 && refusal.slotsUnchanged,
        JSON.stringify(refusal));
      } catch (error) { record('CIRCUIT-SAVE', false, error.message); }
    }

    // -- 9-12. THE CONTINUE ROUND TRIP -------------------------------------------------------
    // Save, restart the page, load it back, and re-run every playability assertion. This is the
    // path a returning player is on and it was completely untested: the reported broken frame had
    // no onboarding card and no mission tracker, which is a LOADED save, not a new game. A check
    // that only ever presses New Game cannot see a load-path regression at all.
    // The round trip already happened on the way IN when booting from a real save, so re-saving
    // would only re-prove it and would write a throwaway slot for no information.
    let saved = false;
    let roundTrip = !REAL_SAVES && !NO_ROUNDTRIP;
    if (GL_ERRORS) {
      // The round trip boots the game a second time and is the half a memory-pressured host kills
      // first. Write the first leg's draw accounting now so a killed run still says what it saw.
      const leg = describeGlSnapshot(await page.evaluate(() => window.__SF_GL_DRAW_ERRORS__?.snapshot?.() ?? null).catch(() => null));
      console.log('  GL DRAW before round trip: ' + formatGlSnapshot(leg));
      try {
        const out = GL_OUT || `.devshots/gl-draw-errors/playable-${Date.now()}/playable.json`;
        mkdirSync(dirname(out), { recursive: true });
        const target = out.replace(/\.json$/, '-first-leg.json');
        writeFileSync(target, JSON.stringify({ at: new Date().toISOString(), report: leg }, null, 1));
        console.log('  GL DRAW written to ' + target);
      } catch (error) { console.log('  GL DRAW could not write its first-leg snapshot: ' + error.message); }
    }
    if (roundTrip) try {
      // mainMenu hides Continue for saves with Math.floor(meta.playtimeS) < 5
      // (TITLE_CONTINUE_MIN_PLAYTIME_S). Under software GL, CONTROLS + LANE-FWD can finish with
      // < 5 s of accumulated playtime; wait for the 5 s floor before writing the quick save.
      await page.waitForFunction(() => Math.floor(window.SF?.state?.meta?.playtimeS || 0) >= 5,
        null, { timeout: T(30000) }).catch(() => {});
      const save = await exerciseSaveScreen(page);
      saved = save.saved && save.errors.length === 0 && save.refused.length === 0;
      record('SAVE', saved, saved ? 'Save screen wrote the quick slot with an authoritative completed receipt'
        : `Save screen did not complete: ${JSON.stringify(save)}`);
    } catch (err) {
      record('SAVE', false, 'saving threw: ' + err.message);
    }

    if (roundTrip && saved) {
      let loaded = false;
      // Declared outside the try: the catch below names the stage the load died in.
      let continueStage = 'harness-reload';
      try {
        // Name the sub-stage in the failure line. A bare "did not return to flight" cannot
        // distinguish "the reloaded page never evaluated its module graph (window.SF absent)"
        // from "Continue's own load gates never released" — the 2026-09-30 capture was the
        // first kind and sat unconfirmed because the error did not say where it died.
        phase = 'harness-reload';
        await page.reload({ waitUntil: 'domcontentloaded', timeout: T(180000) });
        continueStage = 'boot-graph (window.SF)';
        await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: T(60000) });
        continueStage = 'main-menu';
        await page.waitForFunction(() => {
          const el = document.querySelector('[data-screen="mainMenu"]');
          return el && getComputedStyle(el).display !== 'none';
        }, null, { timeout: T(60000) });
        phase = 'menu';
        // Stage-9 remediation: a stray game:started on the restore path is the
        // crash class the worker-side receipt replaced — count any emit here
        // (must stay 0) before pressing Continue.
        await page.evaluate(() => {
          window.__gameStartedCount = 0;
          window.SF.bus.on('game:started', () => { window.__gameStartedCount += 1; });
          window.__playableLoad = { stage: null, error: null };
          window.SF.bus.on('game:loadingProgress', stage => { window.__playableLoad.stage = stage; });
          window.SF.bus.on('save:error', error => { window.__playableLoad.error = error; });
        });
        // Press the real Continue button. mainMenu.js:254 reads the save index and emits
        // game:load with the latest slot; firing the event directly would skip the index lookup,
        // which is itself a place this can break.
        continueStage = 'continue-click';
        const clicked = await clickButton(page, 'Continue');
        if (!clicked) throw new Error('Continue button absent or disabled after saving');
        phase = 'launch';
        continueStage = 'load-gates→flight';
        await page.waitForFunction(() => {
          if (window.__playableLoad?.error) return true;
          const st = window.SF.state;
          const p = st && st.entities && st.entities.get(st.playerId);
          return !!(st && st.mode === 'flight' && p && p.alive);
        }, null, { timeout: T(120000) });
        const loadError = await page.evaluate(() => window.__playableLoad?.error || null);
        if (loadError) throw new Error(`save:error: ${JSON.stringify(loadError)}`);
        continueStage = 'sim-resume';
        await waitForRunningFlight(page);
        phase = 'flight';
        loaded = true;
        record('CONTINUE', true, 'loaded the save back into flight');
      } catch (err) {
        const resumed = await page.evaluate(async () => {
          const st = window.SF?.state;
          let worker = null;
          try {
            const reply = await window.SF?.laneRpc?.('probeState', {});
            const result = reply?.result;
            worker = result ? { tick: result.tick, simTime: result.simTime, mode: result.mode,
              timeScale: result.timeScale, timeEffects: result.timeEffects, skipFullTick: result.skipFullTick,
              ui: result.ui, render: result.render, saveDiag: result.saveDiag,
              gameStartedEmits: result.gameStartedEmits, lastRpcAck: result.lastRpcAck } : null;
          } catch (_) { /* the frozen route may have no responding worker */ }
          return { tick: st?.tick, simTime: st?.simTime, mode: st?.mode, paused: st?.ui?.paused,
            timeScale: st?.timeScale, timeEffects: window.SF?.timeEffects?.describeRequests?.(),
            docked: st?.ui?.docked, screenStack: st?.ui?.screenStack,
            sectorShellAdmission: st?.render?.loadSession?.holds?.sectorShellAdmission, loading: window.__playableLoad,
            loop: { lifecycle: window.SF?.loop?.getLifecycleState?.(), suspended: window.SF?.loop?.isSuspended?.(),
              diagnostics: window.SF?.loop?.getDiagnostics?.() },
            veils: [...document.querySelectorAll('#boot-overlay, .sf-loading, #sf-loading, [data-screen="loading"]')]
              .map(el => ({ id: el.id, display: getComputedStyle(el).display, visible: !!el.getClientRects().length })),
            topScreen: st?.ui?.topScreen, worker, lane: window.SF?.simLaneDiag?.(),
            screens: [...document.querySelectorAll('[data-screen]')].filter(el => el.getClientRects().length)
              .map(el => el.dataset.screen) };
        }).catch(() => null);
        record('CONTINUE', false, `Continue did not return to flight (stage: ${continueStage}): ${err.message} — ${JSON.stringify(resumed)}`);
      }
      if (loaded) await assertPlayable(page, '~LOAD');
      else for (const step of ['PILOT', 'HULL', 'WORLD', 'CONTROLS']) record(step + '~LOAD', false, 'skipped (Continue failed)');
    } else if (roundTrip) {
      for (const step of ['CONTINUE', 'PILOT~LOAD', 'HULL~LOAD', 'WORLD~LOAD', 'CONTROLS~LOAD']) record(step, false, 'skipped (save failed)');
    }
  } else {
    for (const step of ['PILOT', 'HULL', 'WORLD', 'CONTROLS']) record(step, false, 'skipped (never reached flight)');
  }

  // -- SWARM DOOR LAUNCH ----------------------------------------------------------------------
  // Reload to a fresh main menu (clearing the Adventure sector cook stamp so Swarm runs its own
  // cold Foundry cook rather than a same-sector recook shortcut), then enter round 1 through the
  // Swarm door and verify the ship, hull, arena and controls are live.
  if (INCLUDE_SWARM && bootOk) {
    let swarmInFlight = false;
    let swarmStage = 'harness-reload';
    try {
      phase = 'harness-reload';
      await page.reload({ waitUntil: 'domcontentloaded', timeout: T(180000) });
      swarmStage = 'boot-graph (window.SF)';
      await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: T(60000) });
      swarmStage = 'main-menu';
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-screen="mainMenu"]');
        return el && getComputedStyle(el).display !== 'none';
      }, null, { timeout: T(60000) });
      phase = 'menu';
      const splash = page.locator('#cinematic-splash');
      if (await splash.isVisible().catch(() => false)) {
        await page.keyboard.press('Space');
        await splash.waitFor({ state: 'hidden', timeout: T(8000) }).catch(() => {});
      }
      phase = 'launch';
      swarmStage = 'swarm-door→flight';
      const swarm = await launchSwarmFromMenu(page);
      swarmInFlight = true;
      phase = 'flight';
      record('SWARM', true, `Swarm door entered round ${swarm.wave ?? 1} flight${swarm.arenaId ? ` (${swarm.arenaId})` : ''} and simulation advanced`);
    } catch (err) {
      const detail = await page.evaluate(() => {
        const st = window.SF?.state;
        return {
          mode: st?.mode,
          runKind: st?.run?.kind || null,
          runPhase: st?.run?.phase || null,
          wave: st?.run?.wave ?? null,
          tick: st?.tick,
          simTime: st?.simTime,
          timeScale: st?.timeScale,
          start: window.__playableStart || null,
          screens: [...document.querySelectorAll('[data-screen]')]
            .filter(e => getComputedStyle(e).display !== 'none').map(e => e.dataset.screen),
        };
      }).catch(() => null);
      record('SWARM', false, `Swarm door did not enter round-1 flight (stage: ${swarmStage}): ${err.message} — ${JSON.stringify(detail)}`);
    }
    if (swarmInFlight) await assertPlayable(page, '~SWARM', { skipLaneFwd: true });
    else for (const step of ['PILOT', 'HULL', 'WORLD', 'CONTROLS']) record(step + '~SWARM', false, 'skipped (Swarm launch failed)');
  } else if (INCLUDE_SWARM) {
    for (const step of ['SWARM', 'PILOT~SWARM', 'HULL~SWARM', 'WORLD~SWARM', 'CONTROLS~SWARM']) record(step, false, 'skipped (boot failed)');
  }

  // ── 7. CLEAN ───────────────────────────────────────────────────────────────────────────────
  // One throw inside a per-frame update aborts the rest of that tick — which is how a single
  // stale call signature can blank the vitals, the roster AND the input in one go.
  const unique = [...new Set(pageErrors)];
  record('CLEAN', unique.length === 0, unique.length === 0
    ? 'no uncaught errors'
    : `${unique.length} uncaught error(s):\n      ` + unique.slice(0, 8).map((e) => e.slice(0, 220)).join('\n      '));
  // ── 7b. SHADER ─────────────────────────────────────────────────────────────────────────────
  // A program that fails to link is a console.error, not an exception: the mesh draws black and the
  // frame keeps running. Named separately so the failure reads as what it is, not as "CLEAN".
  const uniqueShader = [...new Set(shaderErrors)];
  record('SHADER', uniqueShader.length === 0, uniqueShader.length === 0
    ? 'no shader compile/link errors'
    : `${uniqueShader.length} shader error(s):\n      ` + uniqueShader.slice(0, 4).map((e) => e.slice(0, 300)).join('\n      '));
  const openingFailure = await page.evaluate(() => {
    const value = window.SF?.state?.render?.loadSession?.picture.preSubmitValidation;
    if (!value || value.ok === true) return null;
    const geometryIds = new Set(value.uncapturedGeometryBufferIds || []);
    const textureIds = new Set(value.uncapturedTextureIds || []);
    const geometryOwners = [];
    const textureOwners = [];
    const instancedPbrCandidates = [];
    const renderSystem = window.SF?.registry?.get?.('render');
    const entityRoots = new Map();
    for (const [id, root] of renderSystem?._meshes || []) {
      if (root) entityRoots.set(root, String(id));
    }
    const plannedLeaves = new Set(
      window.SF?.state?.render?.loadSession?.picture.plan?.compileSubjects || [],
    );
    const baselineProgramKeys = window.SF?.state?.render?.loadSession?.picture.receipt
      ?.before?.programCacheKeys || [];
    const describeOwner = (object) => {
      let root = object;
      while (root?.parent && !entityRoots.has(root)) root = root.parent;
      const entityId = entityRoots.get(root) || null;
      let planned = false;
      for (let cursor = object; cursor; cursor = cursor.parent) {
        if (plannedLeaves.has(cursor)) {
          planned = true;
          break;
        }
        if (cursor === root) break;
      }
      const objectName = object.name || object.type || 'Object3D';
      return entityId == null
        ? objectName
        : `${entityId}:${root.name || root.type || 'entity-root'}:${planned ? 'planned-leaf' : 'late-leaf'}:${objectName}`;
    };
    renderSystem?.scene?.traverse?.((object) => {
      const geometryId = object?.geometry?.uuid ? `uuid:${object.geometry.uuid}` : null;
      if (geometryId && geometryIds.has(geometryId)) {
        geometryOwners.push({ id: geometryId, object: describeOwner(object) });
      }
      const materials = Array.isArray(object?.material)
        ? object.material
        : object?.material ? [object.material] : [];
      if (object?.isInstancedMesh && materials.some((material) => (
        material?.isMeshStandardMaterial || material?.isMeshPhysicalMaterial
      ))) {
        instancedPbrCandidates.push({
          name: object.name || object.type || 'InstancedMesh',
          parent: object.parent?.name || object.parent?.type || null,
          count: object.count || 0,
          visible: object.visible !== false,
          instanceColor: !!object.instanceColor,
          planned: plannedLeaves.has(object),
          producer: object.userData?.openingSubmissionPackage?.producer || null,
          material: materials.map((material) => material?.type || 'Material'),
        });
      }
      for (const material of materials) {
        for (const [slot, texture] of Object.entries(material || {})) {
          const textureId = texture?.isTexture && texture.uuid ? `uuid:${texture.uuid}` : null;
          if (textureId && textureIds.has(textureId)) {
            textureOwners.push({ id: textureId, object: describeOwner(object), slot });
          }
        }
      }
    });
    const uniqueOwnerSummary = (values, keyFn) => {
      const counts = new Map();
      for (const value of values) {
        const key = keyFn(value);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return [...counts.entries()]
        .map(([owner, count]) => ({ owner, count }))
        .sort((a, b) => b.count - a.count || a.owner.localeCompare(b.owner))
        .slice(0, 24);
    };
    return {
      reason: value.reason || null,
      uncaptured: value.uncaptured || [],
      counts: {
        uncapturedPrograms: value.uncapturedProgramKeys?.length || 0,
        uncapturedGeometries: value.uncapturedGeometryBufferIds?.length || 0,
        uncapturedTextures: value.uncapturedTextureIds?.length || 0,
        uncapturedShadows: value.uncapturedShadowResourceIds?.length || 0,
        missingPrograms: value.missingProgramKeys?.length || 0,
        missingGeometries: value.missingGeometryBufferIds?.length || 0,
        missingTextures: value.missingTextureIds?.length || 0,
        missingShadows: value.missingShadowResourceIds?.length || 0,
      },
      geometryOwners: uniqueOwnerSummary(geometryOwners, (entry) => entry.object),
      textureOwners: uniqueOwnerSummary(textureOwners, (entry) => `${entry.object}.${entry.slot}`),
      instancedPbrCandidates: instancedPbrCandidates
        .sort((a, b) => Number(b.visible) - Number(a.visible)
          || b.count - a.count || a.name.localeCompare(b.name))
        .slice(0, 48),
      firstDrawInstancedPbrCandidates:
        window.SF?.state?.render?.openingSubmissionLateInstancedPbr || [],
      lifecycle: {
        firstDrawSubmittedAt:
          window.SF?.state?.render?.loadSession?.picture.firstDrawSubmittedAt ?? null,
        firstPlayableFrameAt: window.SF?.state?.render?.loadSession?.paint?.firstPlayableFrameAt ?? null,
        preSubmitOk:
          window.SF?.state?.render?.loadSession?.picture.preSubmitValidation?.ok ?? null,
        validationOk: window.SF?.state?.render?.loadSession?.picture.validation?.ok ?? null,
        graphFrozen: window.SF?.state?.render?.loadSession?.holds?.graphPublicationFrozen ?? null,
      },
      baselineInstancedPbrProgramKeys: baselineProgramKeys.filter((key) => (
        String(key).startsWith('physical,STANDARD,')
        && /,(8388625|8388627),/.test(String(key))
      )).slice(0, 24),
      sampleUncapturedProgramKeys: (value.uncapturedProgramKeys || []).slice(0, 8),
      sampleMissingProgramKeys: (value.missingProgramKeys || []).slice(0, 8),
    };
  }).catch(() => null);
  if (openingFailure) diagnostics.push(`opening submission: ${JSON.stringify(openingFailure)}`);

  // -- 8. ASSETS ------------------------------------------------------------------------------
  // Separate from CLEAN on purpose. A 404 is a different failure from a thrown exception, it needs
  // a URL to be actionable, and in this build a missing model has historically meant a corrupt
  // asset rather than a code bug -- a distinction worth keeping in the output.
  // Endpoints that are OPTIONAL BY CONTRACT. src/save/sharedPlayerStore.js states in its own
  // header that an absent store must never break anything, and server.js only mounts it when
  // SPACEFACE_PLAYER_STORE_DIR is set. Reporting a designed-optional 404 as a failure is how a
  // check earns a reputation for crying wolf and stops being run at all.
  const OPTIONAL_ROUTES = [
    /__spaceface_player_store/,
    // Packaged-build version receipt. The menu already falls back when it 404s in a local check.
    /spaceface-release-build\.json/,
  ];
  // ERR_ABORTED is not a missing asset. The streaming/LOD layer cancels requests it no longer needs,
  // and the harness's own reload cancels whatever was in flight. Neither is the game being broken,
  // and reporting them as such is how a check earns a reputation for crying wolf. What actually
  // matters -- "is the player's ship there" -- is asserted directly by HULL, which cannot be
  // satisfied by a cancelled request. Aborts are still printed, just not fatal.
  const all = [...new Set(missingAssets)].filter((a) => !OPTIONAL_ROUTES.some((re) => re.test(a)));
  const aborted = all.filter((a) => /ERR_ABORTED/.test(a));
  const assets = all.filter((a) => !/ERR_ABORTED/.test(a));
  if (aborted.length) console.log('  note   ' + aborted.length + ' cancelled request(s) (not a failure):' + NLPAD + aborted.slice(0, 5).join(NLPAD));
  record('ASSETS', assets.length === 0, assets.length === 0
    ? 'every request served'
    : assets.length + ' failed request(s):' + NLPAD + assets.slice(0, 10).join(NLPAD));

  await Promise.all(consoleWarningWork);
  await Promise.all(glRingWork);
  record('AUTHORED HULL', invisibleAuthoredShips.length === 0, invisibleAuthoredShips.length === 0
    ? 'no live entity failed closed as an invisible authored ship'
    : invisibleAuthoredShips.join(NLPAD));

  if (GL_ERRORS) {
    // The whole run's draw count and refusals. A zero here with a green CLEAN is the measurement
    // that the class of error is gone from every route this check exercises.
    const whole = describeGlSnapshot(await page.evaluate(() => window.__SF_GL_DRAW_ERRORS__?.snapshot?.() ?? null).catch(() => null));
    console.log('  GL DRAW at end: ' + formatGlSnapshot(whole));
    const out = GL_OUT || `.devshots/gl-draw-errors/playable-${Date.now()}/playable-end.json`;
    try {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), report: whole }, null, 1));
      console.log('  GL DRAW written to ' + out);
    } catch (error) { console.log('  GL DRAW could not write its snapshot: ' + error.message); }
  }
  if (diagnostics.length) console.log('  diagnostics:' + NLPAD + [...new Set(diagnostics)].slice(0, 12).join(NLPAD));

  const failed = results.filter((r) => !r.ok);
  console.log('');
  if (failed.length) {
    console.log(`GAME IS BROKEN — ${failed.length}/${results.length} checks failed: ${failed.map((f) => f.step).join(', ')} (web root: ${WEB_ROOT_LABEL})`);
    if (VERBOSE) console.log('\nfull results:\n' + JSON.stringify(results, null, 2));
    process.exitCode = 1;
  } else {
    console.log(`Game is playable — ${results.length}/${results.length} checks passed (web root: ${WEB_ROOT_LABEL}).`);
  }
} catch (err) {
  console.error('\ncheck-game-playable could not run:', err && err.stack || err);
  console.error(`  web root: ${WEB_ROOT_LABEL}${WEB_ROOT_DIR ? ` (${WEB_ROOT_DIR})` : ''}`);
  const bootFailures = [...new Set([...pageErrors, ...missingAssets, ...diagnostics])];
  if (bootFailures.length) console.error('  boot diagnostics:\n  ' + bootFailures.slice(0, 16).join('\n  '));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill();
  if (electronApp) {
    await electronApp.close().catch(() => {});
    // cleanup() demands proof the runtime we owned is down before it will delete a profile.
    try { if (electronLaunch) electronLaunch.cleanup({ runtimeClosed: true }); } catch (_) {}
  }
}
