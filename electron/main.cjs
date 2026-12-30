// Electron desktop shell for SpaceFace (Steam-ready).
// Serves the app from a tiny in-process static server on a FIXED localhost port so ES modules +
// the importmap load exactly as they do in a browser, then opens a frameless game window.
//
// The HTTP core (MIME table, dev-freshness, static serving, containment check) lives in
// scripts/lib/gameServer.cjs and is SHARED with server.js so the two launchers can never drift.
// This file is the Electron-only shell: app lifecycle, single-instance lock, GPU switches,
// window creation, fixed-port-for-saves, packaged→bundle root selection.
// `npm run check:launch-policy` enforces that both launchers share that module.
const electron = require('electron');
const { app, BrowserWindow, ipcMain, powerMonitor, powerSaveBlocker, dialog, screen } = electron;
const path = require('path');
// Earliest wall clock the shell can stamp: handed to the renderer via argv so the
// page's boot timeline can place 'electron-process-start' ahead of navigation-start.
const SHELL_PROCESS_STARTED_AT = Date.now();
// Bytecode-cache the shell's own module graph under userData so launches after the first skip
// recompiling the main-process modules below. Isolated evidence keeps its cache inside the
// throwaway profile (its setPath override has not run yet). No-op where the host lacks support.
try {
  const compileCacheBase = process.env.SPACEFACE_ELECTRON_TEST_MODE === 'isolated-evidence'
    && process.env.SPACEFACE_ELECTRON_TEST_USER_DATA
    ? process.env.SPACEFACE_ELECTRON_TEST_USER_DATA
    : app.getPath('userData');
  require('node:module').enableCompileCache?.(path.join(compileCacheBase, 'v8-compile-cache'));
} catch {}
const fs = require('fs');
const { createSaveFileHost, resolvePlayerSaveDir } = require('../scripts/lib/saveFileHost.cjs');
const { createGameServer } = require('../scripts/lib/gameServer.cjs');
const { resolveMountedUserContentDir } = require('../scripts/lib/userContentStore.cjs');
const {
  ELECTRON_STARTUP_TIMEOUT_MS,
  appendLaunchReceipt,
  isAllowedElectronListenerPort,
  isAssetPreloadFailureMessage,
  probeSpaceFacePort,
  resolveElectronLaunchConfig,
  resolveWebRoot,
} = require('../scripts/lib/electronLaunchProtocol.cjs');
const { publicBuildInfo, renderCrashNote, resolveReleaseIdentity } = require('./releaseIdentity.cjs');
const {
  WINDOW_STATE_FILE,
  defaultWindowState,
  readWindowStateFile,
  sanitizeWindowState,
  applyWindowMode,
  writeWindowStateFile,
} = require('./windowState.cjs');
const { configureAutoUpdate } = require('./autoUpdate.cjs');
const { createSessionLog } = require('./sessionLog.cjs');
const { cacheSwitches, summarizeGpuCache } = require('./cacheSwitches.cjs');
const steamworks = require('./steamworks.cjs');
const workshopMods = require('./workshopMods.cjs');

// WEB ROOT: packaged desktop serves the bundled release output in build/web/. Electron dev serves
// the project root so `npm run electron` and `node server.js 8123` run the same source route even
// when a stale build/web directory exists from an earlier package build.
const PROJECT_ROOT = path.join(__dirname, '..');
// The SpaceFace emblem (assets/brand): taskbar / window icon. Packaged builds embed the exe icon from the electron-builder
// config; this covers the live window and the unpackaged run. Windows takes the multi-size ICO (it carries the
// hand-tuned 16/24/32 px frames for the taskbar and title bar); other platforms take the 256 px PNG. A missing
// file leaves Electron's default.
const APP_ICON = path.join(PROJECT_ROOT, 'assets', 'brand', 'exports',
  process.platform === 'win32' ? 'spaceface.ico' : 'spaceface-launcher-256.png');
const BUNDLE_ROOT = path.join(PROJECT_ROOT, 'build', 'web');

// Keep a stable origin for existing preferences and legacy save import.
const PORT = 41788;
const ISOLATED_PORT_RETRY_LIMIT = 3;
const ELECTRON_CONTENT_SECURITY_POLICY = "default-src 'self'; base-uri 'self'; object-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: ws: wss:; worker-src 'self' blob:; media-src 'self' data: blob:";
const KTX2_TRANSCODER_WORKER_PATH = 'vendor/addons/libs/basis/basis_transcoder.worker.js';
// Basis embind uses Function construction. Keep that permission out of the game document and grant
// it only to the deterministic external worker response that owns no DOM or Electron capabilities.
const ELECTRON_KTX2_WORKER_CONTENT_SECURITY_POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval';";
const launchConfig = resolveElectronLaunchConfig(process.env);
const launchPort = launchConfig.isolatedEvidence ? launchConfig.port : PORT;
const playerStoreDir = launchConfig.isolatedEvidence ? null : resolvePlayerSaveDir(process.env);
const evidencePlayerStoreDir = launchConfig.isolatedEvidence && process.env.SPACEFACE_EVIDENCE_PLAYER_STORE === '1'
  ? path.join(launchConfig.userDataDir, 'player-store') : null;
// Historical source overlays are a probe-only feature. Never let an environment variable alter
// the player or packaged route; isolated evidence is the only launch mode that may pin bytes.
const sourceOverlayManifest = launchConfig.isolatedEvidence
  ? String(process.env.SPACEFACE_BASELINE_SOURCE_MANIFEST || '').trim() || null
  : null;
// Player-build route (PLAYER-BUILD-1): an unpackaged Electron shell can serve the lean
// player bundle in build/web exactly like a packaged install, without a full
// electron-builder package. SPACEFACE_WEB_ROOT is explicit-only and honored on a normal
// launch (never packaged). Isolated evidence normally ignores it so a baseline cannot be
// contaminated by accident; the runtime-comparison probe must additionally opt in with
// SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT=1. The root must contain index.html.
const playerWebRoot = (() => {
  if (app.isPackaged) return null;
  const override = String(process.env.SPACEFACE_WEB_ROOT || '').trim();
  if (!override) return null;
  if (launchConfig.isolatedEvidence && (process.env.SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT !== '1' || sourceOverlayManifest)) return null;
  return path.resolve(override);
})();
// The WebContents background-throttling override belongs to isolated evidence profiles.
const allowEvidenceBackgroundExecution = launchConfig.isolatedEvidence === true
  && process.env.SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION === '1';
const hideEvidenceWindow = launchConfig.isolatedEvidence === true
  && process.env.SPACEFACE_EVIDENCE_HIDE_WINDOW === '1';
const offscreenEvidenceWindow = hideEvidenceWindow
  && process.env.SPACEFACE_EVIDENCE_NATIVE_HIDDEN_WINDOW !== '1';
// A visible-but-never-activated probe window (2026-11-21, owner: test windows must not pop in
// front of what he is watching). Shown with showInactive(), never focused; it renders on screen
// through the normal GPU path (unlike the offscreen hide mode) so timings match a player window.
const inactiveEvidenceWindow = launchConfig.isolatedEvidence === true
  && process.env.SPACEFACE_EVIDENCE_SHOW_INACTIVE === '1';
const backgroundThrottling = !allowEvidenceBackgroundExecution;
// An isolated probe window is a framed 1480x920 that the work
// area clamps smaller. SPACEFACE_EVIDENCE_CONTENT_SIZE=1536x864 (isolated evidence only) opens a
// frameless window whose CONTENT is exactly that many CSS pixels at the display's top-left, so a
// probe draws the same number of pixels the player's fullscreen does. Never applies to a player launch.
const evidenceContentSize = (() => {
  if (launchConfig.isolatedEvidence !== true) return null;
  const m = /^(\d{3,5})x(\d{3,5})$/.exec(String(process.env.SPACEFACE_EVIDENCE_CONTENT_SIZE || '').trim());
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
})();
if (process.platform === 'win32' || allowEvidenceBackgroundExecution) {
  // The window may be unfocused or occluded; keep Chromium from backgrounding it.
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
}
const RECEIPT_PATH = process.env.SPACEFACE_LAUNCH_RECEIPT || '';
// The path is read at the first entry: isolated evidence moves userData further down this file.
const sessionLog = createSessionLog({ file: () => path.join(app.getPath('userData'), 'logs', 'session.log') });
const receipt = (status, details = {}) => {
  // Frame rate has its own file and would push everything else out of this one.
  if (status !== 'frame-rate') sessionLog.write(status, details);
  return appendLaunchReceipt(RECEIPT_PATH, status, details);
};
const SHELL_LIFECYCLE_CHANNEL = 'spaceface:shell-lifecycle';
let shellLifecycleSequence = 0;
let powerSuspended = false;
let screenLocked = false;
let powerLifecycleListenersInstalled = false;
let gameServerPortPromise = null;
let windowCreationPromise = null;
let appQuitting = false;
let resolvedUserContentDir;
let fatalBoxShown = false;
const windowQuitPreparation = new WeakMap();
const windowTitleProbe = new WeakMap();
// The screen manager stamps the top screen's name on body.dataset.kScreen; 'mainMenu' only while the title is on top.
const TITLE_PROBE_SOURCE = "(() => !!document.body && document.body.dataset.kScreen === 'mainMenu' && !document.hidden)()";
let stopUpdateOffer = null;
let desktopUpdatesStarted = false;
const windowFocusOnRelaunch = new WeakMap();
// The one live display-sleep blocker id, or null. Held here so no window path can
// ever leave two blockers alive at once.
let displaySleepBlockerId = null;

// User content ("mods") mount, PQ-172.00/.01. Resolved lazily so an isolated-evidence profile's
// userData override (applied at module scope below) governs the mods home too; isolated evidence
// mounts no mods at all. SPACEFACE_USER_CONTENT_DIR is the explicit override.
function mountedUserContentDir() {
  if (resolvedUserContentDir === undefined) {
    resolvedUserContentDir = launchConfig.isolatedEvidence ? null : resolveMountedUserContentDir(process.env, {
      platformDir: path.join(app.getPath('userData'), 'mods'),
    });
  }
  return resolvedUserContentDir;
}

app.on('before-quit', () => {
  appQuitting = true;
  stopDisplaySleepBlocker();
  if (stopUpdateOffer) stopUpdateOffer();
});

const SHELL_QUIT_CHANNEL = 'spaceface:quit';
ipcMain.on(SHELL_QUIT_CHANNEL, () => {
  receipt('quit-requested', {});
  app.quit();
});

// PQ-160.01 clip export: the renderer may save a GIF/MP4 the encoder already produced.
// Filename is a basename only; bytes arrive as base64 so the sandbox never sees a path.
const SHELL_SAVE_CLIP_CHANNEL = 'spaceface:save-clip';
const CLIP_SAVE_MAX_BYTES = 24 * 1024 * 1024;
ipcMain.handle(SHELL_SAVE_CLIP_CHANNEL, async (_event, payload) => {
  const rawName = payload && typeof payload.filename === 'string' ? payload.filename : '';
  const filename = path.basename(rawName).replace(/[^\w.\-]+/g, '_');
  if (!filename || !/\.(gif|mp4)$/i.test(filename)) {
    return { ok: false, error: 'filename must be a .gif or .mp4 basename' };
  }
  const b64 = payload && typeof payload.bytesB64 === 'string' ? payload.bytesB64 : '';
  let bytes;
  try { bytes = Buffer.from(b64, 'base64'); } catch {
    return { ok: false, error: 'clip bytes were not valid base64' };
  }
  if (!bytes.length || bytes.length > CLIP_SAVE_MAX_BYTES) {
    return { ok: false, error: 'clip bytes missing or too large' };
  }
  const defaultDir = playerStoreDir || app.getPath('documents');
  const defaultPath = path.join(defaultDir, filename);
  const parent = _event && _event.sender ? BrowserWindow.fromWebContents(_event.sender) : null;
  const picked = await dialog.showSaveDialog(parent || undefined, {
    title: 'Save clip',
    defaultPath,
    filters: [
      { name: 'GIF', extensions: ['gif'] },
      { name: 'MP4', extensions: ['mp4'] },
    ],
  });
  if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
  const dest = picked.filePath;
  const ext = path.extname(filename).toLowerCase();
  if (path.extname(dest).toLowerCase() !== ext) {
    return { ok: false, error: 'save path extension must match the clip format' };
  }
  fs.writeFileSync(dest, bytes);
  receipt('clip-saved', { path: dest, bytes: bytes.length });
  return { ok: true, path: dest, bytes: bytes.length };
});

function pendingCrashNote() {
  const dir = crashReportsDir();
  if (!dir) return null;
  const read = (name) => {
    try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); }
    catch { return null; }
  };
  const report = read('latest.json');
  const seen = read('seen.json');
  return Date.parse(report?.writtenAt) > (Date.parse(seen?.writtenAt) || 0) ? report : null;
}

ipcMain.handle('spaceface:crash-note-status', () => ({ pending: !!pendingCrashNote() }));
ipcMain.handle('spaceface:crash-note', async (event, request) => {
  const failed = { ok: false, canceled: false };
  if (!request || !['save', 'dismiss'].includes(request.action) || Object.keys(request).length !== 1) return failed;
  const report = pendingCrashNote();
  if (!report) return failed;
  try {
    if (request.action === 'save') {
      const parent = event?.sender && BrowserWindow.fromWebContents(event.sender);
      const picked = await dialog.showSaveDialog(parent || undefined, {
        title: 'Save report',
        defaultPath: path.join(app.getPath('documents'), 'spaceface-report.txt'),
      });
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      await fs.promises.writeFile(picked.filePath, renderCrashNote(report, sessionLog.tail(Date.parse(report.writtenAt))), 'utf8');
    }
    await fs.promises.writeFile(path.join(crashReportsDir(), 'seen.json'),
      JSON.stringify({ writtenAt: report.writtenAt }), 'utf8');
    return { ok: true, canceled: false };
  } catch { return failed; }
});

ipcMain.on('spaceface:simulation-stop', (event, stop) => {
  const dir = crashReportsDir();
  if (!dir || !stop || !event?.senderFrame || event.senderFrame !== event.sender?.mainFrame) return;
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  writeCrashReport({
    reportDir: path.dirname(dir),
    identity: releaseIdentity,
    event: {
      processType: 'sim-worker',
      reason: text(stop.reason, 40),
      message: text(stop.message, 1000),
      // One frame a line, as every other report has it.
      stack: text(stop.stack, 8000).split(' | ').join('\n'),
      mode: text(stop.mode, 40),
      sector: text(stop.sector, 80),
      tick: Number.isSafeInteger(stop.tick) ? stop.tick : null,
    },
  });
});

// Explicit evidence probes use a temporary Chromium profile. Electron's single-instance lock is
// scoped by userData, so applying this before requestSingleInstanceLock gives the probe its own
// lock namespace and keeps player saves/preferences untouched. Normal launches never call setPath.
if (launchConfig.isolatedEvidence) {
  app.setPath('userData', launchConfig.userDataDir);
}

const saveHome = !launchConfig.isolatedEvidence && process.env.SPACEFACE_PLAYER_STORE_DIR?.trim()
  ? playerStoreDir : app.getPath('userData');
const saveFiles = createSaveFileHost(path.join(saveHome, 'saves'), {
  temporary: launchConfig.isolatedEvidence,
  legacyDir: playerStoreDir || evidencePlayerStoreDir,
  recoveredDir: launchConfig.isolatedEvidence ? path.join(saveHome, 'Documents', 'SpaceFace')
    : process.env.SPACEFACE_PLAYER_STORE_DIR?.trim() ? null : path.join(app.getPath('documents'), 'SpaceFace'),
});
ipcMain.handle('spaceface:save-file', async (event, request) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame
      || new URL(frame.url).origin !== 'http://127.0.0.1:' + await ensureGameServerPort()) {
    throw new Error('Invalid save sender');
  }
  return saveFiles.request(request);
});

// PQ-033.01 release identity resolves once: version + build hash (release-receipt digest when
// packaged, git HEAD in dev, env pin for evidence). It feeds crash extras, the readable crash
// report files, and the build-info IPC the title/pause fine print reads through the preload bridge.
const releaseIdentity = resolveReleaseIdentity({ appApi: app, projectRoot: PROJECT_ROOT, env: process.env });

// The title/pause fine print reads version+build through this one channel; the payload is the
// public view only — never paths, env, or process internals.
const SHELL_BUILD_INFO_CHANNEL = 'spaceface:build-info';
ipcMain.handle(SHELL_BUILD_INFO_CHANNEL, () => publicBuildInfo(releaseIdentity));

// Probe-only witness: app.getAppMetrics() attributes CPU and working-set to each Chromium
// process (renderer vs GPU vs utility), so a headless perf probe can tell a GPU-process link
// stall from a renderer busy frame. Renderer main-frame CPU numbers already have in-page
// counters; this is the blind spot they don't cover. Read-only public shape — pid/type only.
const SHELL_PERF_METRICS_CHANNEL = 'spaceface:perf-metrics';
ipcMain.handle(SHELL_PERF_METRICS_CHANNEL, () => app.getAppMetrics().map((m) => ({
  pid: m.pid,
  type: m.type,
  cpuPercent: m.cpu && Number.isFinite(m.cpu.percentCPUUsage) ? m.cpu.percentCPUUsage : 0,
  workingSetKiB: m.memory && Number.isFinite(m.memory.workingSetSize) ? m.memory.workingSetSize : 0,
})));

// HITCH-RECORDER-1: diagnostic reports belong beside player saves in a real shell. Isolated
// evidence must never touch that directory, so its reports stay inside the throwaway userData
// profile (or the explicit evidence player-store when a probe enabled one).
const SHELL_SAVE_HITCH_REPORT_CHANNEL = 'spaceface:save-hitch-report';
const SHELL_LIST_HITCH_REPORTS_CHANNEL = 'spaceface:list-hitch-reports';
const HITCH_REPORT_MAX_CHARS = 32 * 1024 * 1024;
function hitchReportBaseDir() {
  if (playerStoreDir) return playerStoreDir;
  if (evidencePlayerStoreDir) return evidencePlayerStoreDir;
  if (launchConfig.isolatedEvidence) return app.getPath('userData');
  return resolvePlayerSaveDir(process.env);
}
function hitchReportDir() {
  return path.join(hitchReportBaseDir(), 'hitch-reports');
}
function validHitchReportFilename(rawName) {
  const filename = path.basename(typeof rawName === 'string' ? rawName : '').replace(/[^\w.\-]+/g, '_');
  return /^hitch-.*\.json$/i.test(filename) ? filename : null;
}
ipcMain.handle(SHELL_SAVE_HITCH_REPORT_CHANNEL, async (_event, payload) => {
  const filename = validHitchReportFilename(payload && payload.filename);
  if (!filename) return { ok: false, error: 'filename must be a hitch-*.json basename' };
  const json = payload && typeof payload.json === 'string' ? payload.json : '';
  if (!json || json.length > HITCH_REPORT_MAX_CHARS) {
    return { ok: false, error: 'hitch report JSON missing or too large' };
  }
  try {
    const dir = hitchReportDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const filePath = path.join(dir, filename);
    await fs.promises.writeFile(filePath, json, 'utf8');
    receipt('hitch-report-saved', { bytes: json.length });
    return { ok: true, path: filePath, bytes: json.length };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error).slice(0, 240) };
  }
});
ipcMain.handle(SHELL_LIST_HITCH_REPORTS_CHANNEL, async () => {
  try {
    const dir = hitchReportDir();
    const names = (await fs.promises.readdir(dir)).filter((name) => /^hitch-.*\.json$/i.test(name)).sort();
    const rows = [];
    for (const name of names) {
      try {
        const filePath = path.join(dir, name);
        const stat = await fs.promises.stat(filePath);
        rows.push({ id: name, filename: name, path: filePath, bytes: stat.size, mtimeMs: stat.mtimeMs });
      } catch (_) { /* a report disappearing mid-list is not evidence failure */ }
    }
    return rows;
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    return [];
  }
});

// FB-106: Settings asks the shell which mode this window is in. The answer is the
// sender's window only. Isolated evidence never reaches this with a persisted file;
// the launch fullscreen flag above is untouched.
const SHELL_WINDOW_MODE_GET = 'spaceface:window-mode-get';
const SHELL_WINDOW_MODE_SET = 'spaceface:window-mode-set';
function senderWindow(event) {
  const contents = event && event.sender;
  if (!contents || typeof BrowserWindow.fromWebContents !== 'function') return null;
  const win = BrowserWindow.fromWebContents(contents);
  if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return null;
  return win;
}
ipcMain.handle(SHELL_WINDOW_MODE_GET, (event) => {
  const win = senderWindow(event);
  if (!win) return { ok: false, reason: 'no-window' };
  const mode = win.isFullScreen() ? 'fullscreen' : win.isMaximized() ? 'maximized' : 'windowed';
  return { ok: true, mode };
});
ipcMain.handle(SHELL_WINDOW_MODE_SET, (event, payload) => {
  const win = senderWindow(event);
  const mode = applyWindowMode(win, payload && payload.mode);
  if (!mode) return { ok: false, reason: 'bad-mode' };
  // Native fullscreen transitions settle asynchronously; report the accepted request.
  // Subsequent getWindowMode reads the native state after the transition.
  return { ok: true, mode };
});

// PQ-033.03 Steam: the optional steamworks.js binding (absent unless a Steam build adds it) behind two
// allowlisted channels. Unlock requests carry only a known achievement id; status is the public view.
// A direct (non-Steam) build reports available:false, and isolated evidence launches never touch
// Steam. The overlay needs its Chromium switches before app 'ready', so it is armed here.
const steamDistribution = steamworks.resolveDistribution({ env: process.env });
const steamAdapter = steamworks.createSteamworksAdapter({
  env: process.env,
  distribution: steamDistribution,
  disabledReason: launchConfig.isolatedEvidence ? 'isolated-evidence' : null,
  receipt,
});
steamAdapter.enableOverlay();
ipcMain.handle(steamworks.ACHIEVEMENT_UNLOCK_CHANNEL, (_event, payload) => steamAdapter.unlockAchievement(payload));
ipcMain.handle(steamworks.STEAM_STATUS_CHANNEL, () => steamAdapter.publicStatus());

// PQ-172.01 Steam Workshop for the user content directory: publish a local pack by manifest id and
// mirror subscribed items into workshop-<itemId>/ dirs the .00 loader scans. Only a mod id crosses
// the bridge — the shell resolves the directory itself. Non-Steam builds answer unavailable.
const workshopBridge = workshopMods.createWorkshopBridge({
  adapter: steamAdapter,
  userContentDir: mountedUserContentDir,
  receipt,
});
ipcMain.handle(workshopMods.WORKSHOP_STATUS_CHANNEL, () => workshopBridge.status());
ipcMain.handle(workshopMods.WORKSHOP_PUBLISH_CHANNEL, (_event, payload) => workshopBridge.publishMod(payload));
ipcMain.handle(workshopMods.WORKSHOP_SYNC_CHANNEL, () => workshopBridge.syncSubscribed());

// PQ-033.01 crash reports: Crashpad dumps under userData/crashes carry version+build in extras;
// human-readable JSON reports land alongside them on renderer/child-process/uncaught faults. Local
// files only — no upload store.
const CRASH_REPORT_SCHEMA = 'spaceface.crashReport.v1';
let crashReportSequence = 0;
startLeftoverCrashReporter(electron, releaseIdentity);
installCrashReportWriters(electron, releaseIdentity);

// Safe launch after a GPU fault. Three of the hints below push Chromium past its own safety
// nets (the GPU blocklist, the copy-free upload path, the discrete-GPU pin). On a bad driver that
// turns Chromium's safe fallback into a crash loop. A renderer or GPU-process crash in the last ten
// minutes, or --safe-graphics on the command line, leaves exactly those three off for this launch.
// Switches must be appended before 'ready', so the decision is made synchronously at module load.
const SAFE_GRAPHICS_FLAG = '--safe-graphics';
const SAFE_GRAPHICS_FRESH_MS = 10 * 60 * 1000;
const SAFE_GRAPHICS_SCAN_LIMIT = 8;
const SAFE_GRAPHICS_CLOCK_SKEW_MS = 60 * 1000;

function crashReportsDir() {
  let dumps = '';
  try { dumps = String(app.getPath('crashDumps') || ''); } catch (_) {}
  if (!dumps) {
    try { dumps = leftoverCrashDumpDir(app.getPath('userData')); } catch (_) {}
  }
  return dumps ? path.join(dumps, 'reports') : '';
}

// Real faults only: a renderer that crashed, or the GPU process dying. A deliberate kill, a clean
// exit, and every main-process report (startup failure, uncaught exception) say nothing about the
// graphics stack.
function isGpuFaultEvent(event) {
  if (!event || typeof event !== 'object') return false;
  const type = String(event.processType || '').toLowerCase();
  const reason = String(event.reason || '').toLowerCase();
  if (reason === 'clean-exit' || reason === 'killed') return false;
  return type === 'renderer' || type === 'child:gpu';
}

function crashReportAgeMs(report, file, now, fsApi) {
  const stamped = report && typeof report.writtenAt === 'string' ? Date.parse(report.writtenAt) : NaN;
  let writtenAt = stamped;
  if (!Number.isFinite(writtenAt)) {
    try { writtenAt = fsApi.statSync(file).mtimeMs; } catch (_) { writtenAt = NaN; }
  }
  return Number.isFinite(writtenAt) ? now - writtenAt : NaN;
}

// latest.json is the newest report, but a startup-failure report written after a GPU crash replaces
// it; the newest few dated report files keep that earlier GPU fault visible.
function findRecentGpuFault({
  reportsDir,
  now = Date.now(),
  freshMs = SAFE_GRAPHICS_FRESH_MS,
  fsApi = fs,
} = {}) {
  if (!reportsDir) return null;
  let names;
  try { names = fsApi.readdirSync(reportsDir); } catch (_) { return null; }
  const dated = names
    .filter((name) => /^report-.*\.json$/.test(String(name)))
    .sort()
    .reverse()
    .slice(0, SAFE_GRAPHICS_SCAN_LIMIT);
  for (const name of ['latest.json', ...dated]) {
    const file = path.join(reportsDir, name);
    let report;
    try { report = JSON.parse(fsApi.readFileSync(file, 'utf8')); } catch (_) { continue; }
    if (!report || report.schema !== CRASH_REPORT_SCHEMA || !isGpuFaultEvent(report.event)) continue;
    const ageMs = crashReportAgeMs(report, file, now, fsApi);
    if (!Number.isFinite(ageMs) || ageMs > freshMs || ageMs < -SAFE_GRAPHICS_CLOCK_SKEW_MS) continue;
    return {
      file,
      ageMs,
      processType: String(report.event.processType),
      reason: String(report.event.reason || ''),
    };
  }
  return null;
}

function decideSafeGraphics({
  argv,
  commandLine,
  reportsDir,
  now,
  freshMs,
  fsApi,
} = {}) {
  const args = Array.isArray(argv) ? argv : [];
  let flagged = args.some((arg) => arg === SAFE_GRAPHICS_FLAG);
  if (!flagged && commandLine && typeof commandLine.hasSwitch === 'function') {
    try { flagged = commandLine.hasSwitch(SAFE_GRAPHICS_FLAG.slice(2)) === true; } catch (_) {}
  }
  if (flagged) return { safe: true, why: 'flag' };
  const fault = findRecentGpuFault({ reportsDir, now, freshMs, fsApi });
  if (fault) return { safe: true, why: 'recent-crash', fault };
  return { safe: false, why: null };
}

function applyGpuHintSwitches(commandLine, decision) {
  const safe = !!(decision && decision.safe);
  commandLine.appendSwitch('enable-gpu-rasterization');
  if (!safe) commandLine.appendSwitch('enable-zero-copy');
  // Hybrid-GPU systems may hand a browser-style app the power-saving adapter; the game
  // always wants the high-performance GPU. No-op where only one adapter exists.
  if (!safe) commandLine.appendSwitch('force_high_performance_gpu');
}

const safeGraphics = decideSafeGraphics({
  argv: process.argv,
  commandLine: app.commandLine,
  reportsDir: crashReportsDir(),
});
if (safeGraphics.safe) {
  const cause = safeGraphics.why === 'flag'
    ? SAFE_GRAPHICS_FLAG
    : `${safeGraphics.fault.processType} fault ${Math.round(safeGraphics.fault.ageMs / 1000)}s ago`;
  console.log(`[electron] safe graphics launch (${cause}) leaves zero-copy upload and adapter selection to Chromium`);
  receipt('safe-graphics', {
    why: safeGraphics.why,
    fault: safeGraphics.fault ? { processType: safeGraphics.fault.processType, reason: safeGraphics.fault.reason } : null,
  });
}

// A Windows bugcheck interrupted an isolated Electron flight probe. Use Chromium's
// software WebGL mode for disposable local functional checks. Hardware timing runs
// deliberately opt in on a suitable host. The player launch keeps its own policy.
const softwareEvidenceGraphics = process.platform === 'win32' && launchConfig.isolatedEvidence
  && process.env.SPACEFACE_EVIDENCE_HARDWARE_GPU !== '1';
if (softwareEvidenceGraphics) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'swiftshader-webgl');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  console.log('[electron] isolated evidence uses software WebGL');
  receipt('evidence-graphics', { backend: 'swiftshader-webgl', hardware: false });
} else {
  applyGpuHintSwitches(app.commandLine, safeGraphics);
  // Pin the backend on hardware runs to keep same-machine captures comparable.
  const angleBackendChoices = new Set(['d3d9', 'd3d11', 'd3d11on12', 'vulkan', 'gl', 'gles']);
  if (process.platform === 'win32') {
    const requestedAngle = String(process.env.SPACEFACE_ANGLE_BACKEND || '').trim().toLowerCase();
    if (requestedAngle !== 'default') {
      app.commandLine.appendSwitch('use-angle', angleBackendChoices.has(requestedAngle) ? requestedAngle : 'd3d11');
    }
  }
}
// V8 young-gen pacing: the flight loop holds near-zero steady-state allocation, so
// scavenges fire almost only on admission/decode bursts — each is a ~1ms pause that
// can land inside a presented frame. Pinning the nursery at 64MB per semi-space
// (V8's own controller settles at ~16MB under its mutator-utilization model) makes
// burst scavenges several times rarer at equal throughput — a `--max-` cap alone is a
// no-op because the utilization controller, not the ceiling, picks the size.
// js-flags is forwarded to every isolate the shell spawns (renderer + sim + decode
// workers), and a nursery that has been filled once stays committed at both halves:
// at 128MB per half the simulation held 256MB of nursery and the page 162MB before a
// run had started, on a laptop whose graphics context dies when memory runs out. The
// simulation's collections stay under 1% of its time at either size.
// SPACEFACE_SEMI_SPACE_MB overrides the size for probe boxes; 'default' unsets it.
const SEMI_SPACE_MB = Number(String(process.env.SPACEFACE_SEMI_SPACE_MB || '64').trim());
{
  const jsFlags = [];
  if (Number.isInteger(SEMI_SPACE_MB) && SEMI_SPACE_MB >= 8 && SEMI_SPACE_MB <= 512) {
    jsFlags.push(`--min-semi-space-size=${SEMI_SPACE_MB}`, `--max-semi-space-size=${SEMI_SPACE_MB}`);
  }
  // --always-sparkplug and --no-lazy-feedback-allocation stay out: they steady the headless bench, but in
  // this shell Launch was slower with them in four of five paired runs (22 Dec 2026) and fights no smoother.
  // Isolated evidence only: a garbage-collector trace on stdout (every isolate, the sim worker
  // included) so a probe can price collector pauses. Never on a player launch.
  if (launchConfig.isolatedEvidence === true && process.env.SPACEFACE_EVIDENCE_TRACE_GC === '1') jsFlags.push('--trace-gc');
  // Isolated evidence only: an old-generation size experiment (heap-shape probe).
  const oldMb = Number(String(process.env.SPACEFACE_EVIDENCE_OLD_SPACE_MB || '').trim());
  if (launchConfig.isolatedEvidence === true && Number.isInteger(oldMb) && oldMb >= 64 && oldMb <= 4096) jsFlags.push(`--max-old-space-size=${oldMb}`);
  if (jsFlags.length) app.commandLine.appendSwitch('js-flags', jsFlags.join(' '));
}
// Browser-chrome subsystems a localhost game shell never uses — keeps their periodic
// discovery/sync work out of the process.
app.commandLine.appendSwitch('disable-features',
  'MediaRouter,DialMediaRouteProvider,OptimizationHints,Translate,AutofillServerCommunication');
// The game is served entirely same-origin from the in-process loopback server, so Chromium's
// background networking stack (component updater, variations/seed fetches, safe-browsing and
// dictionary downloads) can never produce bytes the app consumes — only wakeups and disk IO.
app.commandLine.appendSwitch('disable-background-networking');
// Remaining browser-process services that still initialize despite the blanket switch:
// the component updater, domain-reliability reporter, and UMA upload scheduling. The shell
// ships no updatable components and uploads nothing, so all three are idle wakeups + IO.
// metrics-recording-only keeps local histogram recording (useful for debugging) while
// cutting the upload path entirely. Page-initiated fetches are unaffected.
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('metrics-recording-only');
// Warm caches across launches (R25/R27): Chromium's default HTTP cache is small next to the
// 672 MB release ship library and 94 MB of UI art, so a warm profile kept re-fetching the
// opening cohort's immutable GLBs and KTX2 bytes it had already downloaded. The cache lives in
// the profile (saves and settings are untouched); sizing it for the library makes a relaunch pay
// only decode, never transport. Loading never gets faster by deferring work — this is the same
// bytes, kept. The GPU program cache beside it keeps the driver's compiled shaders between
// launches, so a second launch reuses them instead of rebuilding behind the loading card.
for (const [name, value] of cacheSwitches({ isolatedEvidence: launchConfig.isolatedEvidence })) {
  app.commandLine.appendSwitch(name, value);
}

async function startServer() {
  let root;
  try {
    root = playerWebRoot
      ? resolveWebRoot({ packaged: true, projectRoot: PROJECT_ROOT, bundleRoot: playerWebRoot })
      : resolveWebRoot({ packaged: app.isPackaged, projectRoot: PROJECT_ROOT, bundleRoot: BUNDLE_ROOT });
  } catch (error) {
    receipt('package-invalid', { code: error.code, message: error.message, entry: error.entry });
    throw error;
  }

  const attemptLimit = launchConfig.isolatedEvidence ? ISOLATED_PORT_RETRY_LIMIT : 1;
  for (let attempt = 1; attempt <= attemptLimit; attempt += 1) {
    const { server, actualPort } = await listenGameServer(root, launchPort);
    if (isAllowedElectronListenerPort({ isolatedEvidence: launchConfig.isolatedEvidence, port: actualPort })) {
      receipt('server-ready', {
        port: actualPort,
        requestedPort: launchPort,
        isolatedEvidence: launchConfig.isolatedEvidence,
        attempt,
        ...summarizeGpuCache(app.getPath('userData')),
      });
      return actualPort;
    }

    await closeListeningServer(server);
    receipt('isolated-port-retry', { port: actualPort, attempt, attemptLimit });
  }

  const error = new Error(`isolated Electron listener repeatedly resolved to forbidden player port ${PORT}`);
  error.code = 'SPACEFACE_ISOLATED_PORT_COLLISION';
  throw error;
}

function ensureGameServerPort() {
  if (!gameServerPortPromise) {
    gameServerPortPromise = startServer().catch((error) => {
      // A failed bind never becomes the retained process server. Initial startup owns the fatal
      // classification below; clearing here prevents a rejected promise from masquerading as a
      // live listener if another lifecycle callback observes it first.
      gameServerPortPromise = null;
      throw error;
    });
  }
  return gameServerPortPromise;
}

async function captureDevWindowPng() {
  if (app.isPackaged) return null;
  const win = BrowserWindow.getAllWindows().find(
    (w) => w && !w.isDestroyed() && w.webContents && !w.webContents.isDestroyed(),
  );
  if (!win) return null;
  const image = await win.webContents.capturePage();
  return image && typeof image.toPNG === 'function' ? image.toPNG() : null;
}

async function listenGameServer(root, requestedPort) {
  let devSimWorkerBundleProvider = null;
  // Development source launches use the measured bundle. Production installs can omit its compiler.
  // Player parity for probes: the owner's `npm run electron` serves the sim worker as ONE bundled
  // file, while every isolated probe used to load it as loose source modules, so no test ever ran
  // the worker artifact the player runs. SPACEFACE_EVIDENCE_PLAYER_WORKER_BUNDLE=1 lets an
  // isolated probe (throwaway profile, own port) serve the same bundle the player gets.
  const playerParityWorkerBundle = launchConfig.isolatedEvidence === true
    && process.env.SPACEFACE_EVIDENCE_PLAYER_WORKER_BUNDLE === '1'
    && !app.isPackaged
    && !sourceOverlayManifest
    && !String(process.env.SPACEFACE_BASELINE_SOURCE_MANIFEST || '').trim();
  const devSimWorkerBundleEnabled = playerParityWorkerBundle || ((process.env.SPACEFACE_DEV_SIM_WORKER_BUNDLE === '1'
    || (process.env.SPACEFACE_DEV_SIM_WORKER_BUNDLE !== '0' && process.env.NODE_ENV !== 'production'))
    && !app.isPackaged
    && !playerWebRoot
    && !launchConfig.isolatedEvidence
    && !sourceOverlayManifest
    && !String(process.env.SPACEFACE_BASELINE_SOURCE_MANIFEST || '').trim()
    && process.env.SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION !== '1'
    && process.env.SPACEFACE_EVIDENCE_HIDE_WINDOW !== '1');
  if (devSimWorkerBundleEnabled) {
    const pinnedWorkerPath = playerParityWorkerBundle
      ? process.env.SPACEFACE_EVIDENCE_PINNED_WORKER_BUNDLE : null;
    if (pinnedWorkerPath) {
      const size = (await fs.promises.stat(pinnedWorkerPath)).size;
      if (!(size > 0 && size <= 96 * 1024 * 1024)) throw new RangeError('Invalid evidence worker bundle size');
      const bytes = await fs.promises.readFile(pinnedWorkerPath);
      if (bytes.length !== size) throw new Error('Evidence worker bundle changed during admission');
      const digest = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
      devSimWorkerBundleProvider = { getBundle: async () => ({ bytes, digest }) };
    } else {
      const { pathToFileURL } = require('node:url');
      const providerUrl = pathToFileURL(path.join(PROJECT_ROOT, 'scripts', 'lib', 'devSimWorkerBundle.mjs')).href;
      const { createDevSimWorkerBundleProvider } = await import(providerUrl);
      devSimWorkerBundleProvider = createDevSimWorkerBundleProvider({ root });
      devSimWorkerBundleProvider.prewarm().catch((error) => {
        console.error('[dev-sim-worker] asynchronous prewarm failed; current requests will rebuild or return 503:', error && (error.stack || error.message) || String(error));
      });
    }
  }
  return new Promise((resolve, reject) => {
    const server = createGameServer({
      root,
      // Packaged GLBs and embedded KTX2 payloads can be tens of megabytes. Keep filesystem
      // admission off Electron's main thread so shell lifecycle and the fixed save origin stay live.
      async: true,
      devDiagnostics: !app.isPackaged && !playerWebRoot,
      // Packaged bytes can't change between launches of one build: pin app-source files
      // immutable so a warm launch skips the module graph's conditional-GET sweep. The pin
      // is keyed to the packaged build digest — a build change clears the origin cache on
      // the next index.html before any stale module can serve.
      appSourceImmutable: app.isPackaged || !!playerWebRoot,
      // Browser launches can reuse Electron's fixed-port listener.
      extraRoutes: [saveFiles.route],
      userContentDir: mountedUserContentDir(),
      sourceOverlay: sourceOverlayManifest,
      devCapturePage: !app.isPackaged && !playerWebRoot ? captureDevWindowPng : undefined,
      ...(devSimWorkerBundleProvider ? { devSimWorkerBundleProvider } : {}),
      staticHeaders: { 'Content-Security-Policy': ELECTRON_CONTENT_SECURITY_POLICY },
      staticHeadersByPath: {
        [KTX2_TRANSCODER_WORKER_PATH]: {
          'Content-Security-Policy': ELECTRON_KTX2_WORKER_CONTENT_SECURITY_POLICY,
        },
      },
    });
    const onListening = () => {
      const address = server.address();
      const actualPort = address && typeof address === 'object' ? address.port : requestedPort;
      resolve({ server, actualPort });
    };
    // Local storage and pictures belong to the fixed origin, so the page's address never changes.
    // If another program holds the port, the server moves and the page is routed to it.
    server.once('error', async (err) => {
      if (err?.code === 'EADDRINUSE' || err?.code === 'EACCES') {
        // A probe that throws must not leave the bind promise unsettled: that is a launch that
        // neither opens a window nor exits.
        let owner = 'unknown';
        try { owner = await probeSpaceFacePort(requestedPort) ? 'spaceface' : 'other'; } catch (_) {}
        // Another copy of the game keeps the port: two copies must not share one browser profile.
        if (owner !== 'spaceface' && !launchConfig.isolatedEvidence) {
          try {
            // A refused bind leaves this listener on the server. It would answer for the moved
            // port before the page is routed there.
            server.removeListener('listening', onListening);
            const serverPort = await serveBehindOrigin(server, requestedPort);
            receipt('port-rerouted', { owner, port: requestedPort, serverPort, message: err.message });
            resolve({ server, actualPort: requestedPort });
            return;
          } catch (error) {
            receipt('port-reroute-failed', { message: receiptText(error?.message || error) });
          }
        }
        receipt('port-conflict', { owner, port: requestedPort, message: err.message });
      }
      reject(err);
    });
    server.listen(requestedPort, '127.0.0.1', onListening);
  });
}

// Listen on any free port and make this session send http requests for the game's own address
// there. Chromium never proxies loopback unless '<-loopback>' takes that exemption away. The page
// must not open until the route is confirmed, or it would load the other program.
async function serveBehindOrigin(server, originPort) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  try {
    const { port } = server.address();
    await app.whenReady();
    const { defaultSession } = electron.session;
    await defaultSession.setProxy({
      mode: 'fixed_servers', proxyRules: `http=127.0.0.1:${port}`, proxyBypassRules: '<-loopback>',
    });
    const route = await defaultSession.resolveProxy(`http://127.0.0.1:${originPort}/`);
    if (route !== `PROXY 127.0.0.1:${port}`) throw new Error(`game address resolved to ${route}`);
    return port;
  } catch (error) {
    await closeListeningServer(server);
    throw error;
  }
}

function closeListeningServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

function systemLifecycleSuspended() {
  return powerSuspended || screenLocked;
}

function deriveWindowLifecycleState(win) {
  if (systemLifecycleSuspended()) return 'system-suspended';
  // An explicitly hidden isolated probe presents offscreen without stealing focus.
  if ((hideEvidenceWindow || inactiveEvidenceWindow) && allowEvidenceBackgroundExecution
    && win && !win.isDestroyed()) {
    return 'foreground-visible';
  }
  if (!win || win.isDestroyed() || win.isMinimized() || !win.isVisible()) {
    return 'hidden-or-minimized';
  }
  return win.isFocused() ? 'foreground-visible' : 'foreground-occluded';
}

function publishWindowLifecycle(win, reason) {
  if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) return false;
  const command = {
    state: deriveWindowLifecycleState(win),
    sequence: ++shellLifecycleSequence,
    reason,
  };
  try {
    win.webContents.send(SHELL_LIFECYCLE_CHANNEL, command);
    return true;
  } catch (error) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      receipt('lifecycle-publish-failed', {
        reason,
        state: command.state,
        sequence: command.sequence,
        message: error && error.message ? error.message : String(error),
      });
    }
    return false;
  }
}

// While the player's own window is focused: a heartbeat the fleet's game lock reads (test launches
// wait, so a second copy of the game never competes for this laptop's one integrated GPU while
// someone is playing), and above-normal scheduling priority for the game's processes so background
// work yields the CPU to it. Player launches only; probes neither announce nor raise themselves.
let stopPlayerPresenceHeartbeat = null;
function startPlayerPresenceHeartbeat() {
  if (launchConfig.isolatedEvidence || stopPlayerPresenceHeartbeat) return;
  let presence = null;
  try { presence = require('../scripts/lib/playerPresence.cjs'); } catch (_) { return; }
  try {
    stopPlayerPresenceHeartbeat = presence.startPlayerPresence({
      isFocused: () => BrowserWindow.getAllWindows().some((w) => !w.isDestroyed()
        && w.isVisible() && !w.isMinimized() && w.isFocused()),
      processIds: () => [process.pid, ...app.getAppMetrics().map((m) => m.pid)],
      // One line in the desktop log each time the game's scheduling state changes.
      onScheduling: (line, details) => {
        console.log(`[electron] scheduling: ${line}`);
        try { receipt('scheduling', details); } catch (_) { /* the log is a courtesy */ }
      },
    });
    app.once('will-quit', () => {
      try { if (stopPlayerPresenceHeartbeat) stopPlayerPresenceHeartbeat(); } catch (_) {}
      stopPlayerPresenceHeartbeat = null;
    });
  } catch (_) { /* presence is a courtesy; the game runs without it */ }
}

function publishAllWindowLifecycles(reason) {
  for (const win of BrowserWindow.getAllWindows()) publishWindowLifecycle(win, reason);
}

function installPowerLifecycleListeners() {
  if (powerLifecycleListenersInstalled) return;
  powerLifecycleListenersInstalled = true;
  powerMonitor.on('suspend', () => {
    powerSuspended = true;
    publishAllWindowLifecycles('suspend');
  });
  powerMonitor.on('resume', () => {
    powerSuspended = false;
    publishAllWindowLifecycles('resume');
  });
  powerMonitor.on('lock-screen', () => {
    screenLocked = true;
    publishAllWindowLifecycles('lock-screen');
  });
  powerMonitor.on('unlock-screen', () => {
    screenLocked = false;
    publishAllWindowLifecycles('unlock-screen');
  });
}

// Controller input does not reset the OS idle timer, so a pad-only round can end
// on a black screen. While the game window is shown and focused, hold the display
// awake; the moment it loses focus, is minimised, hidden or closed, hand the
// screen straight back to the operating system's normal rules.
function startDisplaySleepBlocker() {
  if (displaySleepBlockerId !== null) return;
  if (!powerSaveBlocker || typeof powerSaveBlocker.start !== 'function') return;
  try {
    const id = powerSaveBlocker.start('prevent-display-sleep');
    if (typeof id === 'number') displaySleepBlockerId = id;
  } catch {
    // Keeping the screen awake must never stop the game opening.
  }
}

function stopDisplaySleepBlocker() {
  if (displaySleepBlockerId === null) return;
  const id = displaySleepBlockerId;
  displaySleepBlockerId = null;
  try {
    if (powerSaveBlocker && typeof powerSaveBlocker.stop === 'function') {
      powerSaveBlocker.stop(id);
    }
  } catch {
    // Releasing must never break closing the game.
  }
}

function syncDisplaySleepBlocker(win) {
  if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) {
    stopDisplaySleepBlocker();
    return;
  }
  const visible = typeof win.isVisible !== 'function' || win.isVisible();
  const focused = typeof win.isFocused !== 'function' || win.isFocused();
  const minimized = typeof win.isMinimized === 'function' && win.isMinimized();
  if (visible && focused && !minimized) startDisplaySleepBlocker();
  else stopDisplaySleepBlocker();
}

function bindWindowLifecycle(win) {
  for (const eventName of ['hide', 'minimize', 'show', 'restore', 'focus', 'blur']) {
    win.on(eventName, () => publishWindowLifecycle(win, eventName));
  }
  for (const eventName of ['show', 'restore', 'focus']) {
    win.on(eventName, () => syncDisplaySleepBlocker(win));
  }
  for (const eventName of ['blur', 'minimize', 'hide']) {
    win.on(eventName, () => stopDisplaySleepBlocker());
  }
  win.once('closed', () => stopDisplaySleepBlocker());
  win.webContents.on('did-finish-load', () => publishWindowLifecycle(win, 'did-finish-load'));
}

function installWindowSecurity(win, gameUrl) {
  const gameOrigin = new URL(gameUrl).origin;
  win.webContents.setWindowOpenHandler((details) => {
    receipt('window-open-blocked', { url: receiptText(details && details.url) });
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (isCanonicalGameUrl(targetUrl, gameUrl)) return;
    event.preventDefault();
    receipt('navigation-blocked', { url: receiptText(targetUrl) });
  });

  const permissionSession = win.webContents.session;
  permissionSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => (
    isOwnedPointerLockPermission(win, gameOrigin, webContents, permission, requestingOrigin, details)
  ));
  permissionSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingOrigin = details && (
      details.requestingOrigin || details.securityOrigin || details.requestingUrl
    );
    const allowed = isOwnedPointerLockPermission(
      win,
      gameOrigin,
      webContents,
      permission,
      requestingOrigin,
      details,
    );
    if (!allowed) {
      receipt('permission-denied', {
        permission: receiptText(permission),
        origin: receiptText(requestingOrigin),
      });
    }
    callback(allowed);
  });
}

function isOwnedPointerLockPermission(win, gameOrigin, webContents, permission, requestingOrigin, details) {
  if (permission !== 'pointerLock' || webContents !== win.webContents) return false;
  const candidate = requestingOrigin || details && (
    details.requestingOrigin || details.securityOrigin || details.requestingUrl
  );
  try { return new URL(String(candidate || '')).origin === gameOrigin; }
  catch { return false; }
}

function isCanonicalGameUrl(candidate, gameUrl) {
  try { return new URL(String(candidate || '')).href === gameUrl; }
  catch { return false; }
}

function isCommittedCanonicalLoadAbort(
  code,
  rejectedUrl,
  win,
  gameUrl,
  canonicalLoadCommitted,
  initialCanonicalLoadPending,
) {
  if (initialCanonicalLoadPending !== true
    || canonicalLoadCommitted !== true
    || (code !== 'ERR_ABORTED' && code !== -3)
    || !isCanonicalGameUrl(rejectedUrl, gameUrl)
    || !win || win.isDestroyed()
    || !win.webContents || win.webContents.isDestroyed()) {
    return false;
  }
  try { return isCanonicalGameUrl(win.webContents.getURL(), gameUrl); }
  catch { return false; }
}

function receiptText(value) {
  return String(value || '').slice(0, 500);
}

function leftoverCrashDumpDir(userDataPath) {
  return path.join(String(userDataPath || ''), 'crashes');
}

function leftoverCrashExtra(identity) {
  const extra = {};
  if (identity && typeof identity.version === 'string' && identity.version.trim()) {
    extra.version = identity.version.trim().slice(0, 127);
  }
  if (identity && typeof identity.build === 'string' && identity.build.trim()) {
    extra.build = identity.build.trim().slice(0, 127);
  }
  if (identity && identity.demo === true) extra.demo = 'true';
  return extra;
}

function leftoverCrashIdentity(appApi = app, build = '', demo = false) {
  let version = '';
  try {
    if (appApi && typeof appApi.getVersion === 'function') {
      version = String(appApi.getVersion() || '');
    }
  } catch (_) {}
  return leftoverCrashExtra({ version, build, demo });
}

function startLeftoverCrashReporter(electronApi = electron, identity = null) {
  const crashReporter = electronApi && electronApi.crashReporter;
  const appApi = (electronApi && electronApi.app) || app;
  if (!crashReporter || typeof crashReporter.start !== 'function') {
    return { started: false, reason: 'crashReporter-missing' };
  }

  let userDataPath = '';
  try {
    if (appApi && typeof appApi.getPath === 'function') {
      userDataPath = String(appApi.getPath('userData') || '');
    }
  } catch (_) {}

  const dumpDir = leftoverCrashDumpDir(userDataPath);
  try {
    if (dumpDir && appApi && typeof appApi.setPath === 'function') {
      appApi.setPath('crashDumps', dumpDir);
    }
  } catch (_) {}

  const extra = leftoverCrashIdentity(appApi, identity && identity.build, !!(identity && identity.demo));
  // Product name travels with the packaged identity: a demo build dumps under
  // "SpaceFace Demo" so a demo crash report names the flavor it came from.
  let productName = 'SpaceFace';
  try {
    const named = appApi && typeof appApi.getName === 'function' ? String(appApi.getName() || '') : '';
    if (named.trim()) productName = named.trim();
  } catch (_) {}
  crashReporter.start({
    productName,
    uploadToServer: false,
    extra,
    globalExtra: extra,
  });
  return { started: true, dumpDir, extra };
}

// A crashpad .dmp is binary; the done-when asks for a report that names the build. So every
// process-level fault also writes a plain JSON report next to the dumps, and refreshes
// crashes/reports/latest.json so the newest crash is always one file deep.

function writeCrashReport({ reportDir, identity, event }) {
  const dir = path.join(String(reportDir || ''), 'reports');
  const writtenAt = new Date().toISOString();
  const report = {
    schema: CRASH_REPORT_SCHEMA,
    writtenAt,
    version: identity && identity.version ? String(identity.version) : '',
    build: identity && identity.build ? String(identity.build) : '',
    packaged: !!(identity && identity.packaged),
    demo: !!(identity && identity.demo),
    event: event || {},
    uptimeSeconds: typeof process.uptime === 'function' ? Math.round(process.uptime()) : null,
    pid: typeof process.pid === 'number' ? process.pid : null,
    runtime: collectRuntimeIdentity(),
  };
  const body = `${JSON.stringify(report, null, 2)}\n`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = writtenAt.replace(/[:.]/g, '-');
    const written = path.join(dir, `report-${stamp}-${report.pid || 0}-${++crashReportSequence}.json`);
    fs.writeFileSync(written, body, 'utf8');
    const latestPath = path.join(dir, 'latest.json');
    fs.writeFileSync(latestPath + '.tmp', body, 'utf8');
    fs.renameSync(latestPath + '.tmp', latestPath);
    receipt('crash-report-written', { path: written, processType: report.event.processType });
    return { written, report };
  } catch (error) {
    receipt('crash-report-write-failed', {
      message: error && error.message ? error.message : String(error),
    });
    return { written: null, report };
  }
}

function installCrashReportWriters(electronApi = electron, identity = releaseIdentity) {
  const appApi = (electronApi && electronApi.app) || app;
  const dialogApi = (electronApi && electronApi.dialog) || dialog;
  let dumpDir = '';
  try {
    if (appApi && typeof appApi.getPath === 'function') {
      dumpDir = String(appApi.getPath('crashDumps') || '');
    }
  } catch (_) {}
  if (!dumpDir) return { installed: false, reason: 'no-dump-dir' };

  const emit = (event) => writeCrashReport({ reportDir: dumpDir, identity, event });
  // process-gone fires on ordinary teardown too — 'clean-exit' on every normal quit, and Chromium
  // routinely kills/respawns GPU and utility children. None of those are the crash this file is
  // for; only real faults write reports, and a quitting app reports nothing.
  if (typeof appApi.on === 'function') {
    appApi.on('render-process-gone', (_event, webContents, details = {}) => {
      const reason = details && details.reason;
      if (appQuitting || reason === 'clean-exit') return;
      // A webContents already mid-teardown throws on any property access.
      let webContentsId = null;
      try { webContentsId = webContents && !webContents.isDestroyed() ? (webContents.id ?? null) : null; }
      catch (_) {}
      emit({
        processType: 'renderer',
        reason: reason || '',
        exitCode: (details && details.exitCode) ?? null,
        webContentsId,
      });
    });
    appApi.on('child-process-gone', (_event, details = {}) => {
      const reason = details && details.reason;
      if (appQuitting || reason === 'clean-exit' || reason === 'killed') return;
      emit({
        processType: details && details.type ? `child:${details.type}` : 'child',
        reason: reason || '',
        exitCode: (details && details.exitCode) ?? null,
        serviceName: (details && details.serviceName) || '',
      });
    });
  }
  if (typeof process.on === 'function') {
    process.on('uncaughtException', (error) => {
      const { written } = emit({
        processType: 'main',
        reason: 'uncaughtException',
        message: error && error.message ? String(error.message).slice(0, 1000) : String(error || ''),
        stack: String((error && error.stack) || error || '').slice(0, 8000),
      });
      // The handler suppresses Node's own stderr dump; keep the crash loud on dev consoles.
      console.error(error);
      // A player's game that just vanishes looks like it never ran: say what happened, once, and
      // where the report is. The exit runs on dismissal or the grace window, whichever first.
      // exit() bypasses will-quit, so a downloaded update does not auto-install on a crash-quit.
      try {
        reportFatalAndExit(describeUnexpectedFailure(error, {
          reportPath: written,
          reportDir: path.join(dumpDir, 'reports'),
        }), () => { if (typeof process.exit === 'function') process.exit(1); }, dialogApi);
      } catch (_) {
        if (typeof process.exit === 'function') process.exit(1);
      }
    });
  }
  return { installed: true, reportDir: path.join(dumpDir, 'reports') };
}

function collectRuntimeIdentity() {
  const versions = process.versions || {};
  return {
    electron: versions.electron || null,
    chromium: versions.chrome || null,
    node: versions.node || null,
    v8: versions.v8 || null,
    packaged: app.isPackaged === true,
    executablePath: readAppPath('exe') || process.execPath || null,
    resourcesPath: process.resourcesPath || null,
    userDataPath: readAppPath('userData'),
  };
}

function readAppPath(name) {
  try { return typeof app.getPath === 'function' ? app.getPath(name) : null; }
  catch { return null; }
}

// ── Failures the player can see ───────────────────────────────────────────────────────────────
// A double-clicked game that exits, or sits on a blank window, reads as "it never ran". These
// helpers turn the silent endings (startup failure, main-process fault, dead or hung renderer)
// into a plain message that names the crash report. Isolated evidence and the store-migration run
// never raise modal boxes: a blocking box would hang an unattended probe, and an automatic reload
// would hide the very crash the probe exists to witness.
const STARTUP_ERROR_TITLE = 'SpaceFace could not start';
const FATAL_ERROR_TITLE = 'SpaceFace has stopped';
const RENDERER_AUTO_RELOAD_WINDOW_MS = 2 * 60 * 1000;
const UNRESPONSIVE_GRACE_MS = 15 * 1000;
const UNRESPONSIVE_RECHECK_MS = 30 * 1000;
const INTENTIONAL_KILL_GRACE_MS = 5 * 1000;

function shellDialogsEnabled() {
  return !launchConfig.isolatedEvidence;
}

function firstLine(value, max = 300) {
  const text = String(value == null ? '' : value).split(/\r?\n/)[0].trim();
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

function crashReportLine(reportPath, reportDir) {
  if (reportPath) return `A crash report was saved to:\n${reportPath}`;
  if (reportDir) return `Crash reports are kept in:\n${reportDir}`;
  return '';
}

function describeStartupFailure(error, { port = launchPort, reportPath = '', reportDir = '' } = {}) {
  const code = error && error.code;
  let cause;
  if (code === 'EADDRINUSE' || (code === 'EACCES' && error.syscall === 'listen')) {
    cause = `Another copy of SpaceFace, or another program, is already using the connection (port ${port}) that SpaceFace needs. Close it and try again.`;
  } else if (code === 'SPACEFACE_PACKAGED_BUNDLE_MISSING') {
    cause = 'SpaceFace\'s game files are missing or incomplete. Please reinstall the game and try again.';
  } else {
    const detail = firstLine(error && error.message ? error.message : error);
    cause = `The game window could not be opened.${detail ? `\n\nDetails: ${detail}` : ''}`;
  }
  return {
    title: STARTUP_ERROR_TITLE,
    message: [cause, crashReportLine(reportPath, reportDir)].filter(Boolean).join('\n\n'),
  };
}

function describeUnexpectedFailure(error, { reportPath = '', reportDir = '' } = {}) {
  const detail = firstLine(error && error.message ? error.message : error);
  const where = crashReportLine(reportPath, reportDir);
  const lines = ['SpaceFace ran into an unexpected problem and has to close.'];
  if (detail) lines.push(`Details: ${detail}`);
  if (where) lines.push(where, 'If it keeps happening, please send that report along when you tell us about it.');
  return { title: FATAL_ERROR_TITLE, message: lines.join('\n\n') };
}

// At most one fatal box per process, none while the player is already quitting, and never a
// reason to skip the exit that follows. The box is deliberately asynchronous: a synchronous
// modal (dialog.showErrorBox) pins the main thread until dismissed, and an undismissed one
// used to keep the process — and its single-instance lock — alive forever, so every later
// launch claimed "already running" with no game behind it. The exit happens on dismissal or
// after the grace window, whichever comes first.
const FATAL_BOX_GRACE_MS = 60 * 1000;

function reportFatalAndExit({ title, message }, exitNow, dialogApi = dialog) {
  let exiting = false;
  const finish = () => {
    if (exiting) return;
    exiting = true;
    try { exitNow(); } catch (_) { /* a failed exit attempt must not loop */ }
  };
  if (fatalBoxShown || appQuitting || !shellDialogsEnabled()
    || !dialogApi || typeof dialogApi.showMessageBox !== 'function') {
    finish();
    return;
  }
  fatalBoxShown = true;
  try {
    Promise.resolve(dialogApi.showMessageBox({
      type: 'error',
      title: String(title || ''),
      message: String(message || ''),
      buttons: ['OK'],
      noLink: true,
    })).catch(() => {}).finally(finish);
    const timer = setTimeout(finish, FATAL_BOX_GRACE_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
  } catch (_) {
    finish();
  }
}

// Startup failures used to leave no file at all (the launch receipt exists only for probes), so the
// box had nothing to point at. Write the same readable report the other faults write.
function writeStartupFailureReport(error) {
  let dumpDir = '';
  try { dumpDir = String(app.getPath('crashDumps') || ''); } catch (_) {}
  if (!dumpDir) return { written: null, reportDir: '' };
  const reportDir = path.join(dumpDir, 'reports');
  try {
    const { written } = writeCrashReport({
      reportDir: dumpDir,
      identity: releaseIdentity,
      event: {
        processType: 'main',
        reason: 'startup-failed',
        code: error && error.code ? String(error.code) : '',
        message: error && error.message ? String(error.message).slice(0, 1000) : String(error || ''),
        stack: String((error && error.stack) || error || '').slice(0, 8000),
      },
    });
    return { written, reportDir };
  } catch (_) {
    return { written: null, reportDir };
  }
}

// A renderer that dies or hangs after the page has loaded must not leave a blank window. One
// automatic reload per RENDERER_AUTO_RELOAD_WINDOW_MS (the boot path's single-retry rule); a second
// death inside that window asks the player. A hang is offered Wait / Reload once it has lasted
// UNRESPONSIVE_GRACE_MS. Everything is injectable so the shell tests drive it without Electron.
function createRendererRecovery({
  win,
  gameUrl,
  appApi = null,
  onStartupGpuGone = null,
  dialogApi = null,
  quitApp = () => {},
  onReceipt = () => {},
  now = () => Date.now(),
  setTimer = typeof setTimeout === 'function' ? setTimeout : null,
  clearTimer = typeof clearTimeout === 'function' ? clearTimeout : null,
  isQuitting = () => false,
  isSuspended = () => false,
} = {}) {
  const canAsk = !!(dialogApi && typeof dialogApi.showMessageBox === 'function');
  let armed = false;
  let disposed = false;
  let lastAutoReloadAt = null;
  let dialogOpen = false;
  // A renderer death reported while a dialog is already open (the hang box, or a failed restart's
  // box). Kept so it is handled once the box is answered, instead of being dropped with its timer.
  let pendingGone = null;
  let unresponsive = false;
  let unresponsiveTimer = null;
  let ignoreGoneUntil = 0;
  let autoReloading = null;

  function live() {
    try {
      return !disposed && !!win && !win.isDestroyed() && !!win.webContents && !win.webContents.isDestroyed();
    } catch (_) {
      return false;
    }
  }

  function clearUnresponsiveTimer() {
    if (unresponsiveTimer === null) return;
    try { if (clearTimer) clearTimer(unresponsiveTimer); } catch (_) {}
    unresponsiveTimer = null;
  }

  function armUnresponsiveTimer(delayMs) {
    clearUnresponsiveTimer();
    if (!setTimer) return;
    unresponsiveTimer = setTimer(onUnresponsiveTimer, delayMs);
    if (unresponsiveTimer && typeof unresponsiveTimer.unref === 'function') unresponsiveTimer.unref();
  }

  function finishAutoReload(attempt) {
    if (autoReloading !== attempt) return false;
    autoReloading = null;
    if (attempt.timer !== null) clearTimer?.(attempt.timer);
    return true;
  }

  // The canonical game URL, not a history reload: it always lands on the one origin the saves live
  // under. After a hang the stuck process is ended first so the load gets a fresh one.
  function reloadGame({ fromHang = false, source = null } = {}) {
    if (!live()) return false;
    const contents = win.webContents;
    if (fromHang && typeof contents.forcefullyCrashRenderer === 'function') {
      ignoreGoneUntil = now() + INTENTIONAL_KILL_GRACE_MS;
      try { contents.forcefullyCrashRenderer(); } catch (_) { ignoreGoneUntil = 0; }
    }
    if (autoReloading) finishAutoReload(autoReloading);
    // Every reload carries a deadline — the automatic one and the ones the player picks in the
    // Reload dialogs alike. A load that never settles must surface as a failed restart, not a
    // dark window with nothing left to click. A process death recorded while this load runs
    // (pairedLoss) stays with the attempt, so settling — success, failure or timeout — reports it.
    const attempt = { source: source || 'manual', pairedLoss: false, timer: null };
    autoReloading = attempt;
    if (setTimer) {
      attempt.timer = setTimer(() => {
        if (!finishAutoReload(attempt)) return;
        onReloadFailed(new Error('The replacement game window did not finish opening in time.'), attempt.pairedLoss);
      }, ELECTRON_STARTUP_TIMEOUT_MS);
      attempt.timer?.unref?.();
    }
    let pending;
    try { pending = contents.loadURL(gameUrl); } catch (error) { pending = Promise.reject(error); }
    Promise.resolve(pending).then(() => {
      const pairedLoss = attempt.pairedLoss;
      if (!finishAutoReload(attempt)) return;
      // The page arrived even though a process died under the load. That death keeps its retry
      // through the same dialog instead of being dropped with the finished attempt.
      if (pairedLoss) onReloadFailed(new Error('A game process stopped while the replacement window was opening.'), true);
    }, (error) => {
      if (finishAutoReload(attempt)) onReloadFailed(error, attempt.pairedLoss);
    });
    return true;
  }

  function onReloadFailed(error, pairedLoss = false) {
    const code = error && error.code;
    onReceipt('renderer-reload-failed', {
      code: code === undefined ? null : code,
      message: receiptText(error && error.message ? error.message : error),
    });
    // A newer navigation can supersede this one. A paired process death can also abort it.
    if (!pairedLoss && (code === 'ERR_ABORTED' || code === -3)) return;
    if (!live() || isQuitting()) return;
    void offerGoneChoice('The game window could not be restarted.');
  }

  async function ask(options) {
    if (!canAsk) return null;
    dialogOpen = true;
    try {
      const result = await (live() && win.isVisible?.() !== false
        ? dialogApi.showMessageBox(win, options)
        : dialogApi.showMessageBox(options));
      return result && typeof result.response === 'number' ? result.response : null;
    } catch (_) {
      return null;
    } finally {
      dialogOpen = false;
    }
  }

  async function offerGoneChoice(message) {
    if (dialogOpen || !live() || isQuitting()) return;
    onReceipt('renderer-recovery-dialog', { kind: 'gone' });
    const response = await ask({
      type: 'error',
      title: 'SpaceFace',
      message,
      detail: 'SpaceFace already tried restarting it. Progress up to your last save is kept. Reload to try again, or quit and open the game again.',
      buttons: ['Reload', 'Quit'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) {
      pendingGone = null;
      reloadGame();
    } else if (response === 1) {
      pendingGone = null;
      quitApp();
    } else {
      settlePendingGone();
    }
  }

  async function offerUnresponsiveChoice() {
    onReceipt('renderer-recovery-dialog', { kind: 'unresponsive' });
    const response = await ask({
      type: 'warning',
      title: 'SpaceFace',
      message: 'SpaceFace is not responding.',
      detail: 'It may just be busy. Wait to give it more time, or Reload to restart the game window.',
      buttons: ['Wait', 'Reload'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response === 1) {
      // A renderer that already died while the box was up has nothing left to end.
      const alreadyGone = pendingGone !== null;
      pendingGone = null;
      unresponsive = false;
      reloadGame({ fromHang: !alreadyGone });
    } else if (pendingGone !== null) {
      // Wait was chosen, but the renderer died behind the box: waiting cannot help a dead window.
      settlePendingGone();
    } else if (unresponsive && live() && !isQuitting()) {
      armUnresponsiveTimer(UNRESPONSIVE_RECHECK_MS);
    }
  }

  function onGone(_event, details, source = 'renderer') {
    const reason = details && details.reason;
    unresponsive = false;
    clearUnresponsiveTimer();
    if (!armed || !live() || isQuitting() || reason === 'clean-exit') return;
    // The process we just ended on purpose (Reload after a hang) reports in as gone; that is the
    // reload already under way, not a new crash to spend the budget on.
    if (source === 'renderer' && ignoreGoneUntil > 0 && now() < ignoreGoneUntil) {
      ignoreGoneUntil = 0;
      return;
    }
    // One GPU failure can take the renderer down with it. The canonical navigation already
    // under way owns that recovery and will report a failed replacement if it cannot load.
    if (autoReloading && autoReloading.source !== source) {
      // A GPU-triggered reload already answers the original renderer's exit: that exit is part
      // of the same failure that started the reload, and the replacement load (or its deadline)
      // reports any real failure. Only a loss in the replacement itself earns the dialog.
      if (source === 'renderer' && autoReloading.source === 'gpu') return;
      autoReloading.pairedLoss = true;
      return;
    }
    if (dialogOpen) {
      pendingGone = { reason, source };
      return;
    }
    recoverFromGone(reason, source);
  }

  function onGpuGone(event, details) {
    if (details?.type?.toLowerCase() !== 'gpu' || !live() || isQuitting()
        || details.reason === 'clean-exit' || details.reason === 'killed') return;
    if (armed) onGone(event, details, 'gpu');
    else onStartupGpuGone?.(details);
  }

  // The recovery proper: one automatic reload per window, then ask. It also runs for a death held
  // behind a dialog (settlePendingGone), once the answer is in and the window state is rechecked.
  function recoverFromGone(reason, source) {
    const at = now();
    if (lastAutoReloadAt === null || at - lastAutoReloadAt >= RENDERER_AUTO_RELOAD_WINDOW_MS) {
      lastAutoReloadAt = at;
      onReceipt('renderer-auto-reload', { reason: receiptText(reason), source });
      reloadGame({ source });
      return;
    }
    void offerGoneChoice('The game window stopped working again.');
  }

  function settlePendingGone() {
    const held = pendingGone;
    pendingGone = null;
    if (held === null || !armed || !live() || isQuitting()) return;
    recoverFromGone(held.reason, held.source);
  }

  function onUnresponsive() {
    if (!armed || !live() || !canAsk) return;
    unresponsive = true;
    onReceipt('renderer-unresponsive', {});
    if (unresponsiveTimer === null && !dialogOpen) armUnresponsiveTimer(UNRESPONSIVE_GRACE_MS);
  }

  function onResponsive() {
    unresponsive = false;
    clearUnresponsiveTimer();
  }

  function onUnresponsiveTimer() {
    unresponsiveTimer = null;
    if (!unresponsive || !armed || !live() || isQuitting()) return;
    // A sleeping or locked machine looks hung on wake; ask later, not now.
    if (isSuspended() || dialogOpen) {
      armUnresponsiveTimer(UNRESPONSIVE_GRACE_MS);
      return;
    }
    void offerUnresponsiveChoice();
  }

  function dispose() {
    appApi?.removeListener?.('child-process-gone', onGpuGone);
    if (autoReloading) finishAutoReload(autoReloading);
    disposed = true;
    pendingGone = null;
    clearUnresponsiveTimer();
  }

  const api = {
    arm() { armed = true; },
    dispose,
    onGone,
    onUnresponsive,
    onResponsive,
    bind() {
      const contents = win.webContents;
      contents.on('render-process-gone', onGone);
      contents.on('unresponsive', onUnresponsive);
      contents.on('responsive', onResponsive);
      appApi?.on('child-process-gone', onGpuGone);
      if (typeof win.once === 'function') win.once('closed', dispose);
      return api;
    },
  };
  return api;
}

// ── FB-106: the desktop shell remembers its window ────────────────────────────────────────────
// One window-state.json under userData: bounds + mode, written on resize/move/mode changes
// (debounced) and flushed on close. Restored on the next create and validated against the
// CURRENT displays, so a monitor that went away can never strand the window off-screen.
// Isolated evidence keeps its throwaway profile and never persists window state.
const WINDOW_STATE_SAVE_DEBOUNCE_MS = 600;

function collectDisplayAreas() {
  try {
    if (typeof screen.getAllDisplays !== 'function') return [];
    return screen.getAllDisplays().map((display) => ({
      bounds: display && display.bounds,
      workArea: display && display.workArea,
    }));
  } catch {
    return [];
  }
}

function captureWindowState(win) {
  if (!win || win.isDestroyed()) return null;
  try {
    const bounds = typeof win.getNormalBounds === 'function' ? win.getNormalBounds() : win.getBounds();
    const mode = win.isFullScreen() ? 'fullscreen' : win.isMaximized() ? 'maximized' : 'windowed';
    return {
      x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
      mode,
    };
  } catch {
    return null;
  }
}

function bindWindowStatePersistence(win, windowStatePath) {
  if (!windowStatePath) return;
  let saveTimer = null;
  const flush = () => {
    if (saveTimer !== null) {
      try { clearTimeout(saveTimer); } catch { /* ignore */ }
      saveTimer = null;
    }
    // A minimized window's bounds are meaningless; keep the last good ones.
    if (win.isDestroyed() || win.isMinimized()) return;
    const state = captureWindowState(win);
    if (state) writeWindowStateFile(windowStatePath, state);
  };
  const schedule = () => {
    if (saveTimer !== null) return;
    saveTimer = setTimeout(() => { saveTimer = null; flush(); }, WINDOW_STATE_SAVE_DEBOUNCE_MS);
    if (saveTimer && typeof saveTimer.unref === 'function') saveTimer.unref();
  };
  for (const eventName of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    win.on(eventName, schedule);
  }
  win.on('close', flush);
}

function startDesktopUpdates() {
  if (desktopUpdatesStarted || appQuitting || !app.isPackaged || launchConfig.isolatedEvidence
      || steamDistribution === steamworks.DISTRIBUTION_STEAM) return;
  desktopUpdatesStarted = true;
  try {
    const update = configureAutoUpdate({
      appApi: app,
      distribution: steamDistribution,
      receipt,
      dialogApi: dialog,
      browserWindowApi: BrowserWindow,
      requestRestart(win, install) {
        if (win) windowQuitPreparation.get(win)?.(install);
        else if (!appQuitting && BrowserWindow.getAllWindows().length === 0) install();
      },
      isAtTitle: async () => {
        const win = BrowserWindow.getAllWindows()[0];
        const probe = win && windowTitleProbe.get(win);
        return probe ? probe() : false;
      },
    });
    stopUpdateOffer = update && typeof update.stop === 'function' ? update.stop : null;
    if (update && update.enabled === false) receipt('update-skipped', { reason: update.reason });
  } catch (error) {
    receipt('update-check-failed', { message: receiptText(error?.message || error) });
  }
}

async function createWindow() {
  installPowerLifecycleListeners();
  // macOS keeps the application process alive after the last window closes. Reuse the one
  // process-owned fixed-origin listener when Dock activation creates a replacement window; a
  // second bind would collide with our own server and strand the player without a window.
  const port = await ensureGameServerPort();
  // FB-106: restore the remembered window before the renderer loads. Isolated evidence keeps
  // its throwaway profile and never persists; its fullscreen launch contract is unchanged.
  const windowStatePath = launchConfig.isolatedEvidence
    ? null
    : path.join(app.getPath('userData'), WINDOW_STATE_FILE);
  const displays = windowStatePath ? collectDisplayAreas() : [];
  const rememberedWindow = windowStatePath ? sanitizeWindowState(readWindowStateFile(windowStatePath), displays) : null;
  const windowState = rememberedWindow ?? defaultWindowState(displays);
  const win = new BrowserWindow({
    width: evidenceContentSize?.width ?? windowState.width,
    height: evidenceContentSize?.height ?? windowState.height,
    x: evidenceContentSize ? 0 : rememberedWindow && rememberedWindow.mode === 'windowed' ? rememberedWindow.x : undefined,
    y: evidenceContentSize ? 0 : rememberedWindow && rememberedWindow.mode === 'windowed' ? rememberedWindow.y : undefined,
    // A fixed evidence client can be shorter than the resizable player window.
    ...(evidenceContentSize
      ? { useContentSize: true, frame: false, resizable: false }
      : { minWidth: 1024, minHeight: 640 }),
    backgroundColor: '#05070d', title: 'SpaceFace', show: false, icon: APP_ICON,
    fullscreen: windowState.mode === 'fullscreen',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      // Every text input in the UI already carries spellcheck="false"; turning the webPreference
      // off skips the hunspell/dictionary service entirely instead of per-element opt-outs.
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [`--sf-shell-boot-at=${SHELL_PROCESS_STARTED_AT}`],
      backgroundThrottling,
      offscreen: offscreenEvidenceWindow,
      // Each module is fetched once per launch, so the 'code' heat check never arms on
      // this graph; 'bypassHeatCheck' writes the V8 code cache on first load and lets
      // later launches deserialize bytecode instead of recompiling every module.
      v8CacheOptions: 'bypassHeatCheck',
    },
  });
  if (offscreenEvidenceWindow) {
    win.webContents.setFrameRate(60);
    win.webContents.startPainting();
  }
  const gameUrl = `http://127.0.0.1:${port}/`;
  // FB-106: a remembered maximized shell comes back maximized; fullscreen already applied above.
  if (rememberedWindow && rememberedWindow.mode === 'maximized') win.maximize();
  bindWindowStatePersistence(win, windowStatePath);
  let canonicalLoadCommitted = false;
  let initialCanonicalLoadPending = false;
  let canonicalRetryAvailable = !launchConfig.isolatedEvidence;
  let retryableNavigationFailure = null;
  let onInitialRendererGone = null;
  let startupPairedGoneSource = null;
  let initialLoadReady = false;
  let firstPaintReady = false;
  let startupTimer = null;
  let startupAbandoned = false;
  const cancelStartupTimer = () => {
    if (startupTimer === null) return;
    clearTimeout(startupTimer);
    startupTimer = null;
  };
  let focusWhenReady = false;
  const focusGameWindow = () => {
    if (startupAbandoned || win.isDestroyed() || appQuitting || hideEvidenceWindow
      || inactiveEvidenceWindow) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  };
  windowFocusOnRelaunch.set(win, () => {
    if (!firstPaintReady || !initialLoadReady) {
      focusWhenReady = true;
      return;
    }
    focusGameWindow();
  });

  function canRetryCanonicalNavigation(code, url) {
    return canonicalRetryAvailable && initialCanonicalLoadPending && !canonicalLoadCommitted
      && !appQuitting && (code === 'ERR_FAILED' || code === -2) && isCanonicalGameUrl(url, gameUrl)
      && !win.isDestroyed() && !win.webContents.isDestroyed();
  }

  // Normal close remains cancellable until the renderer's save owner has settled its
  // existing exit save and shared-store writes. Forced process termination has no such guarantee.
  const QUIT_SAVE_DEADLINE_MS = 30 * 1000;
  let quitPrepared = false;
  let quitPreparing = false;
  let quitDeadlineTimer = null;
  let quitToken = 0;
  let installAfterSave = null;
  let closeAfterSave = false;
  // Explicit Quit chosen in renderer recovery (offerGoneChoice) is the ONE close allowed to
  // finish at the save deadline without an acknowledgement, because it already judged the
  // replacement page unusable. It is pending from the recovery quitApp callback until the
  // quit preparation it starts binds it to that preparation's token; an ordinary window
  // close (and a normal desktop quit, which also sets appQuitting) never sets it.
  let pendingRecoveryQuit = false;
  let recoveryQuitToken = null;
  const quitContents = win.webContents;
  let preparedUpdateQuit = null;
  const clearPreparedUpdateQuit = () => {
    if (preparedUpdateQuit === null) return;
    electron.autoUpdater?.removeListener('before-quit-for-update', preparedUpdateQuit);
    preparedUpdateQuit = null;
  };
  const canPrepareQuit = () => canonicalLoadCommitted && !quitContents.isDestroyed()
    && !quitContents.isCrashed?.();
  const clearQuitDeadline = () => {
    if (quitDeadlineTimer === null) return;
    try { clearTimeout(quitDeadlineTimer); } catch (_) {}
    quitDeadlineTimer = null;
  };
  const releaseInterruptedQuit = () => {
    if (!quitPreparing) return;
    clearQuitDeadline();
    quitPreparing = false;
    // Interruption, navigation and the deadline all abandon this token: invalidating it
    // (below) also drops the recovery intent bound to it, so a stale reply or a later
    // ordinary close can never inherit the escape.
    if (recoveryQuitToken === quitToken) recoveryQuitToken = null;
    pendingRecoveryQuit = false;
    quitToken += 1;
    installAfterSave = null;
    closeAfterSave = false;
    appQuitting = false;
  };
  // The one retire funnel for a page swap (reload commit or a destroyed renderer): the
  // preload that owned the save request does not survive either, even though the
  // WebContents object does. Beyond abandoning any in-flight preparation, this drops the
  // idle leftovers a settled preparation can leave behind — a pending recovery intent
  // never bound to a token, and the armed 'before-quit-for-update' listener whose save
  // receipt came from the OLD page. Without this, that stale listener would set
  // quitPrepared when the updater later fires and let a close (or the install quit)
  // bypass the new page's save entirely. Startup state is deliberately not cleared
  // here: the first did-navigate is the initial commit the startup deadline still owns,
  // and the startup gone handler is already disarmed by onInitialRendererGone being
  // nulled when the initial load settles.
  const retireStalePageHandlers = () => {
    releaseInterruptedQuit();
    pendingRecoveryQuit = false;
    recoveryQuitToken = null;
    clearPreparedUpdateQuit();
    quitPrepared = false;
  };
  // The one refusal reused by every path where a live save owner did not confirm: a failed
  // exit save, a deadline expiry, or a send that threw. The window and run stay alive.
  const showSaveNotFinishedRefusal = async () => {
    try {
      await dialog.showMessageBox(win, {
        type: 'error', title: 'Save not finished',
        message: 'The game could not finish saving before closing.',
        detail: 'Check the save and try quitting again.',
        buttons: ['Return to game'], defaultId: 0,
      });
    } catch (_) { /* the window can close while the dialog is opening */ }
  };
  // The save acknowledgement has a deadline: a failed replacement page may never answer, and
  // its close must not trust the original page's commit forever. Silence from a live save
  // owner is never a successful quit — an ordinary preparation that expires is refused and
  // the window stays open for a fresh attempt with a new token. The only deadline escape is
  // an explicit recovery Quit bound to this token (the player already chose to leave a
  // failed replacement). An update restart still needs the save receipt, so its preparation
  // is released at expiry instead: no close, and the installer is never authorized.
  const onQuitDeadline = (token) => {
    if (!quitPreparing || token !== quitToken) return;
    const shouldClose = closeAfterSave;
    const install = installAfterSave;
    const isRecoveryQuit = recoveryQuitToken === token;
    releaseInterruptedQuit();
    if (install || !shouldClose) return;
    if (isRecoveryQuit) {
      quitPrepared = true;
      if (!win.isDestroyed()) win.close();
      return;
    }
    void showSaveNotFinishedRefusal();
  };
  const armQuitDeadline = (token) => {
    clearQuitDeadline();
    quitDeadlineTimer = setTimeout(() => onQuitDeadline(token), QUIT_SAVE_DEADLINE_MS);
    quitDeadlineTimer?.unref?.();
  };
  const onQuitRendererGone = () => {
    if (!quitPreparing || win.isDestroyed()) return;
    const shouldClose = closeAfterSave;
    // Releases (and invalidates) this token, recovery intent included: a dead renderer
    // has no save owner left to silence, so an ordinary close may finish here.
    releaseInterruptedQuit();
    // An ordinary close can finish without a renderer. A restart for an
    // update still needs the save receipt, so renderer recovery owns that case.
    if (!shouldClose) return;
    quitPrepared = true;
    win.close();
  };
  const onQuitPrepared = async (event, token, result) => {
    if (event.sender !== quitContents || !quitPreparing || token !== quitToken) return;
    // This response settles the preparation: drop its bound recovery intent with its token.
    if (recoveryQuitToken === token) recoveryQuitToken = null;
    pendingRecoveryQuit = false;
    clearQuitDeadline();
    quitPreparing = false;
    const install = installAfterSave;
    installAfterSave = null;
    closeAfterSave = false;
    if (win.isDestroyed() || quitContents.isDestroyed()) return;
    if (result?.ok === true) {
      if (install) {
        // The installer starts before the updater asks Electron to quit.
        // Reuse this save only for the native updater's confirmed shutdown.
        clearPreparedUpdateQuit();
        preparedUpdateQuit = () => {
          preparedUpdateQuit = null;
          quitPrepared = true;
        };
        electron.autoUpdater?.once('before-quit-for-update', preparedUpdateQuit);
        try { install(); }
        catch (error) {
          clearPreparedUpdateQuit();
          receipt('update-install-failed', { message: receiptText(error?.message || error) });
        }
      } else {
        quitPrepared = true;
        win.close();
      }
      return;
    }
    appQuitting = false;
    await showSaveNotFinishedRefusal();
  };
  ipcMain.on('spaceface:quit-prepared', onQuitPrepared);
  quitContents.on('render-process-gone', onQuitRendererGone);
  quitContents.on('unresponsive', releaseInterruptedQuit);
  // WebContents survives a main-frame reload, but the preload that owns its
  // save request does not. A new document must get a fresh token on next close.
  quitContents.on('did-navigate', retireStalePageHandlers);
  // A destroyed renderer retires the same page state; render-process-gone alone does
  // not cover a WebContents destroyed without a crash report.
  quitContents.on('destroyed', retireStalePageHandlers);
  win.once('closed', () => {
    cancelStartupTimer();
    clearQuitDeadline();
    // The window is gone: no pending or bound recovery intent may outlive it.
    pendingRecoveryQuit = false;
    recoveryQuitToken = null;
    clearPreparedUpdateQuit();
    windowQuitPreparation.delete(win);
    windowTitleProbe.delete(win);
    windowFocusOnRelaunch.delete(win);
    ipcMain.removeListener('spaceface:quit-prepared', onQuitPrepared);
    if (!quitContents.isDestroyed()) {
      quitContents.removeListener('render-process-gone', onQuitRendererGone);
      quitContents.removeListener('unresponsive', releaseInterruptedQuit);
      quitContents.removeListener('did-navigate', retireStalePageHandlers);
      quitContents.removeListener('destroyed', retireStalePageHandlers);
    }
  });
  const requestQuitPreparation = (install = null) => {
    clearPreparedUpdateQuit();
    if (!install) closeAfterSave = true;
    if (quitPreparing) {
      // An explicit recovery Quit that arrives while a preparation is already in flight
      // binds to that preparation's token, so its deadline uses the recovery escape.
      if (pendingRecoveryQuit) {
        recoveryQuitToken = quitToken;
        pendingRecoveryQuit = false;
      }
      return;
    }
    quitPreparing = true;
    installAfterSave = install;
    const token = ++quitToken;
    if (pendingRecoveryQuit) {
      recoveryQuitToken = token;
      pendingRecoveryQuit = false;
    }
    try {
      quitContents.send('spaceface:prepare-quit', token);
      armQuitDeadline(token);
    }
    catch (_) {
      const isRecoveryQuit = recoveryQuitToken === token;
      releaseInterruptedQuit();
      if (install) return;
      if (isRecoveryQuit || !canPrepareQuit()) {
        // No usable save handoff remains: an explicit recovery Quit, or a renderer that is
        // actually gone. Honor the close without claiming a save.
        quitPrepared = true;
        if (!win.isDestroyed()) win.close();
        return;
      }
      // The renderer still reports healthy but the handoff send failed. That is not a saved
      // quit: refuse exactly like a failed or silent save and keep the window alive.
      void showSaveNotFinishedRefusal();
    }
  };
  windowQuitPreparation.set(win, (install) => {
    if (appQuitting || win.isDestroyed()) return;
    if (canPrepareQuit()) requestQuitPreparation(install);
    else if (!canonicalLoadCommitted) install();
  });
  windowTitleProbe.set(win, async () => {
    if (appQuitting || win.isDestroyed() || !canPrepareQuit()) return false;
    try { return (await win.webContents.executeJavaScript(TITLE_PROBE_SOURCE, true)) === true; } catch (_) { return false; }
  });
  win.on('close', (event) => {
    // A crashed renderer has no save owner to acknowledge a close. Keep the
    // normal handoff for a healthy renderer, including one that has recovered.
    if (quitPrepared || !canPrepareQuit()) return;
    event.preventDefault();
    requestQuitPreparation();
  });
  installWindowSecurity(win, gameUrl);
  if (process.platform === 'win32' && typeof win.hookWindowMessage === 'function') {
    require('./chaseTrackpad.cjs').installChaseTrackpad(win, ipcMain, gameUrl);
  }
  // BrowserWindow.loadURL() can reject with ERR_ABORTED when the already-committed canonical page
  // reloads itself before Electron settles the original promise. That is no longer a startup
  // failure. Observe the main-frame commit directly rather than inferring it from promise timing.
  win.webContents.on('did-finish-load', () => {
    if (isCanonicalGameUrl(win.webContents.getURL(), gameUrl)) canonicalLoadCommitted = true;
  });
  bindWindowLifecycle(win);
  function onStartupProcessGone(details, source) {
    if (!onInitialRendererGone || details?.reason === 'clean-exit') return;
    // One failure can report twice, once per process: the GPU and renderer notifications reach
    // this same reject. The counterpart report still belongs to the navigation that failed, so
    // the retry spends it here instead of letting it reject the replacement attempt. Only a
    // further loss in the replacement can reject the retry.
    if (startupPairedGoneSource === source) {
      startupPairedGoneSource = null;
      return;
    }
    startupPairedGoneSource = source === 'gpu' ? 'renderer' : 'gpu';
    const error = new Error('The game picture stopped while opening SpaceFace.');
    error.code = 'SPACEFACE_INITIAL_RENDERER_GONE';
    error.reason = receiptText(details?.reason);
    error.source = source;
    onInitialRendererGone(error);
  }
  // A renderer that dies or hangs after the page loaded must not strand a blank window. Armed below
  // once the first load has settled; until then startup failure owns the outcome. Evidence probes
  // keep a crash visible instead of reloading past it.
  const recovery = launchConfig.isolatedEvidence ? null : createRendererRecovery({
    win,
    gameUrl,
    appApi: app,
    onStartupGpuGone: (details) => onStartupProcessGone(details, 'gpu'),
    dialogApi: dialog,
    // OfferGoneChoice's Quit marks this window's pending recovery intent before quitting,
    // so the close it starts binds the intent to that preparation's token (cleared with
    // the token on interruption, navigation, response or close). It is never inferred
    // from appQuitting, which an ordinary desktop quit also sets.
    quitApp: () => {
      pendingRecoveryQuit = true;
      app.quit();
    },
    onReceipt: receipt,
    isQuitting: () => appQuitting,
    isSuspended: systemLifecycleSuspended,
  }).bind();
  win.removeMenu();
  win.webContents.on('before-input-event', (event, input) => {
    if (input && input.type === 'keyDown') {
      if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) {
        if (typeof win.setFullScreen === 'function' && typeof win.isFullScreen === 'function') {
          win.setFullScreen(!win.isFullScreen());
          event.preventDefault();
        }
      }
    }
  });
  function showReadyWindow() {
    if (startupAbandoned || !firstPaintReady || !initialLoadReady || win.isDestroyed()) return;
    cancelStartupTimer();
    receipt('window-ready', {
      port,
      backgroundThrottling,
      evidenceBackgroundOverride: allowEvidenceBackgroundExecution,
      fullscreen: win.isFullScreen(),
    });
    if (inactiveEvidenceWindow) win.showInactive();
    else if (!hideEvidenceWindow) win.show();
    if (focusWhenReady) {
      focusWhenReady = false;
      focusGameWindow();
    }
    // The load receipt can describe a still-hidden window. Resample after
    // opening it so presentation can start even if a native event is omitted.
    publishWindowLifecycle(win, 'show');
    // The packaged window has already opened over loopback. A failed external feed is only logged.
    startDesktopUpdates();
  }
  win.on('ready-to-show', () => {
    if (firstPaintReady || startupAbandoned) return;
    firstPaintReady = true;
    showReadyWindow();
  });
  win.webContents.on('render-process-gone', (_event, details) => onStartupProcessGone(details, 'renderer'));
  win.webContents.on('did-fail-load', (_event, code, message, url, isMainFrame) => {
    if (!isMainFrame) return;
    if (isCommittedCanonicalLoadAbort(
      code,
      url,
      win,
      gameUrl,
      canonicalLoadCommitted,
      initialCanonicalLoadPending,
    )) return;
    const failure = { code, message, url };
    if (canRetryCanonicalNavigation(code, url)) {
      retryableNavigationFailure = failure;
      return;
    }
    if (initialCanonicalLoadPending) canonicalRetryAvailable = false;
    receipt('navigation-failed', failure);
  });
  // NO-FREEZE recorder (owner bug 2026-11-21): every freeze the game itself detects
  // lands in userData/freeze-log.jsonl — one JSON line per episode, carrying what
  // the simulation was waiting on (the detector's own attribution) and which input
  // devices were connected. The owner's next real session is then the reproduction
  // no synthetic test can stand in for. Isolated evidence launches write to their
  // own temp userData, so probes never pollute the owner's log.
  const freezeLogPath = path.join(app.getPath('userData'), 'freeze-log.jsonl');
  let freezeLogWrites = 0;
  const FREEZE_LOG_MAX_LINES = 400;
  function appendFreezeRecord(record) {
    try {
      if (freezeLogWrites === 0 && fs.existsSync(freezeLogPath)
        && fs.statSync(freezeLogPath).size > 2 * 1024 * 1024) {
        try { fs.renameSync(freezeLogPath, `${freezeLogPath}.1`); } catch (_) { /* keep appending */ }
      }
      if (freezeLogWrites >= FREEZE_LOG_MAX_LINES) return;
      freezeLogWrites++;
      fs.appendFileSync(freezeLogPath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (_) { /* the recorder must never disturb the game */ }
  }
  // A device list is fetched per episode (never per frame): a phantom pad or a
  // drifting stick is a freeze suspect, so its presence belongs on the record.
  async function freezeDeviceSnapshot() {
    try {
      const source = await Promise.race([
        win.webContents.executeJavaScript(
          '(() => { try { return JSON.stringify([...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean).map((g) => g.id)); } catch (_) { return "[]"; } })()',
          true,
        ),
        new Promise((resolve) => setTimeout(() => resolve('[]'), 1500)),
      ]);
      const ids = JSON.parse(source);
      return Array.isArray(ids) ? ids : [];
    } catch (_) { return []; }
  }
  let recordedVersion = null;
  try { recordedVersion = (publicBuildInfo && publicBuildInfo().version) || app.getVersion(); } catch (_) { /* cosmetic */ }
  appendFreezeRecord({
    at: new Date().toISOString(),
    kind: 'session-start',
    version: recordedVersion,
    note: 'freeze recorder armed: world-motion holds and sim-lane freeze episodes land here with connected input devices',
  });
  let motionHoldReceipts = 0;
  // Ordinary frame rate (src/core/frameRateLog.js): one line per ten live seconds. It goes to the
  // launch log and to its own file, never to the freeze log (it would fill that in an hour) and
  // never against the eight-row hold cap. About 360 lines an hour; capped at four hours a session.
  const frameRateLogPath = path.join(app.getPath('userData'), 'frame-rate-log.jsonl');
  let frameRateLines = 0;
  function appendFrameRate(message) {
    if (frameRateLines >= 1440) return;
    let row = null;
    try { row = JSON.parse(message.slice('[frame-rate] '.length)); } catch (_) { return; }
    if (!row || typeof row !== 'object') return;
    delete row.schema; // the launch receipt keeps its own schema field
    frameRateLines++;
    receipt('frame-rate', row);
    try {
      if (frameRateLines === 1) {
        if (fs.existsSync(frameRateLogPath) && fs.statSync(frameRateLogPath).size > 1024 * 1024) {
          try { fs.renameSync(frameRateLogPath, `${frameRateLogPath}.1`); } catch (_) { /* keep appending */ }
        }
        fs.appendFileSync(frameRateLogPath, `${JSON.stringify({ at: new Date().toISOString(), kind: 'session-start', version: recordedVersion })}\n`, 'utf8');
      }
      fs.appendFileSync(frameRateLogPath, `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`, 'utf8');
    } catch (_) { /* the recorder must never disturb the game */ }
  }
  win.webContents.on('console-message', (details) => {
    const message = details && details.message;
    if (typeof message === 'string' && message.startsWith('[frame-rate] ')) { appendFrameRate(message); return; }
    if (typeof message === 'string' && message.startsWith('[world-motion-hold] ')
      && motionHoldReceipts < 8) {
      motionHoldReceipts++;
      receipt('world-motion-hold', { message: message.slice(0, 8192) });
    }
    if (typeof message === 'string'
      && (message.startsWith('[world-motion-hold] ') || message.includes('[simLane] freeze episode'))) {
      freezeDeviceSnapshot().then((devices) => {
        appendFreezeRecord({
          at: new Date().toISOString(),
          kind: message.includes('freeze episode') ? 'freeze-episode' : 'motion-hold',
          devices,
          message: message.slice(0, 8192),
        });
      });
    }
    if (isAssetPreloadFailureMessage(message)) {
      receipt('asset-preload-failed', { message: receiptText(message) });
    } else if (details?.level === 'error') {
      sessionLog.write('page-error', { message, source: `${details.sourceId}:${details.lineNumber}` });
    }
  });
  // One player-facing launch URL: Electron and a browser tab both boot the same game route.
  // Release-only debug stripping is handled by the production bundle, not by a gameplay URL flag.
  const navigationDeadline = new Promise((_, reject) => {
    startupTimer = setTimeout(() => {
      startupTimer = null;
      startupAbandoned = true;
      recovery?.dispose();
      const error = new Error('The game window did not finish opening in time. Close this message and launch SpaceFace again.');
      error.code = 'SPACEFACE_INITIAL_WINDOW_TIMEOUT';
      if (initialCanonicalLoadPending) reject(error);
      else handleWindowCreationFailure(error);
    }, ELECTRON_STARTUP_TIMEOUT_MS);
    startupTimer?.unref?.();
  });
  initialCanonicalLoadPending = true;
  try {
    for (;;) {
      const rendererGone = new Promise((_, reject) => { onInitialRendererGone = reject; });
      try {
        await Promise.race([rendererGone, win.loadURL(gameUrl), navigationDeadline]);
        break;
      } catch (error) {
        if (error?.code === 'SPACEFACE_INITIAL_RENDERER_GONE' && canonicalRetryAvailable
          && !appQuitting && !win.isDestroyed() && !win.webContents.isDestroyed()) {
          // A dead renderer can strand the load promise. Spend the same one
          // retry as a failed navigation, from the same save origin and deadline.
          canonicalRetryAvailable = false;
          canonicalLoadCommitted = false;
          firstPaintReady = false;
          retryableNavigationFailure = null;
          receipt('canonical-navigation-retry', { code: error.code, reason: error.reason, source: error.source, url: gameUrl });
          continue;
        }
        if (isCommittedCanonicalLoadAbort(
          error?.code, error?.url, win, gameUrl, canonicalLoadCommitted, initialCanonicalLoadPending,
        )) {
          receipt('canonical-reload-aborted-after-commit', { code: error.code, url: win.webContents.getURL() });
          break;
        }
        if (!canRetryCanonicalNavigation(error?.code, error?.url ?? retryableNavigationFailure?.url)) {
          if (retryableNavigationFailure) receipt('navigation-failed', retryableNavigationFailure);
          throw error;
        }
        // Retry the observed pre-commit ERR_FAILED once, on the original window and save origin.
        canonicalRetryAvailable = false;
        retryableNavigationFailure = null;
        receipt('canonical-navigation-retry', { code: error.code, url: gameUrl });
      } finally {
        onInitialRendererGone = null;
      }
    }
  } catch (error) {
    cancelStartupTimer();
    throw error;
  } finally {
    initialCanonicalLoadPending = false;
  }
  if (recovery) recovery.arm();
  initialLoadReady = true;
  showReadyWindow();
  // win.webContents.openDevTools();
}

function handleWindowCreationFailure(error) {
  receipt('startup-failed', { code: error && error.code, message: error && error.message ? error.message : String(error) });
  console.error('[electron] desktop startup failed:', error);
  // Leave a report and tell the player why nothing opened, then exit. Neither step may stop the exit.
  try {
    const { written, reportDir } = writeStartupFailureReport(error);
    reportFatalAndExit(describeStartupFailure(error, { reportPath: written, reportDir }), () => app.exit(1));
  } catch (_) {
    app.exit(1);
  }
}

function requestGameWindow() {
  if (appQuitting) return null;
  if (!windowCreationPromise) {
    let trackedPromise;
    trackedPromise = createWindow()
      .catch(handleWindowCreationFailure)
      .finally(() => {
        if (windowCreationPromise === trackedPromise) windowCreationPromise = null;
      });
    windowCreationPromise = trackedPromise;
  }
  return windowCreationPromise;
}

// Windows taskbar identity: same id as package.json build.appId, so the taskbar button, pinned shortcut and
// Alt-Tab entry all resolve to the SpaceFace icon instead of the host Electron's. No-op off Windows.
if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') {
  app.setAppUserModelId('com.spaceface.game');
}

// Single-instance lock: a second launch focuses the existing window instead of starting a rival
// server that would lose the fixed port (and split saves across origins).
if (!app.requestSingleInstanceLock()) {
  receipt('existing-instance', { port: launchPort });
  app.quit();
} else {
  receipt('starting', {
    port: launchPort,
    isolatedEvidence: launchConfig.isolatedEvidence,
    lockNamespace: launchConfig.lockNamespace,
    version: releaseIdentity.version,
    build: releaseIdentity.build,
    backgroundThrottling,
    evidenceBackgroundOverride: allowEvidenceBackgroundExecution,
    runtime: collectRuntimeIdentity(),
  });
  // Binding the loopback listener is pure Node work; run it while Chromium still initializes
  // so it leaves the window-critical path. The first awaiter still owns failure handling.
  void ensureGameServerPort().catch(() => {});
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) {
      windowFocusOnRelaunch.get(w)?.();
    } else {
      // macOS can keep the first application process alive after its last window closes. A later
      // executable launch is still player intent to see the game, so recover through the same
      // single-flight path as Dock activation rather than silently consuming the launch.
      void requestGameWindow();
    }
  });
  app.whenReady()
    .then(() => {
      void requestGameWindow();
      startPlayerPresenceHeartbeat();
      // Steam delivers its own updates. Initialize the local achievement bridge at the title.
      if (!launchConfig.isolatedEvidence && steamDistribution === steamworks.DISTRIBUTION_STEAM) {
        receipt('update-skipped', { reason: 'steam-distribution' });
        steamAdapter.init();
      }
    })
    .catch(handleWindowCreationFailure);
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void requestGameWindow();
    }
  });
}

module.exports.CRASH_REPORT_SCHEMA = CRASH_REPORT_SCHEMA;
module.exports.SAFE_GRAPHICS_FLAG = SAFE_GRAPHICS_FLAG;
module.exports.applyGpuHintSwitches = applyGpuHintSwitches;
module.exports.createRendererRecovery = createRendererRecovery;
module.exports.decideSafeGraphics = decideSafeGraphics;
module.exports.describeStartupFailure = describeStartupFailure;
module.exports.describeUnexpectedFailure = describeUnexpectedFailure;
module.exports.findRecentGpuFault = findRecentGpuFault;
module.exports.installCrashReportWriters = installCrashReportWriters;
module.exports.leftoverCrashDumpDir = leftoverCrashDumpDir;
module.exports.leftoverCrashExtra = leftoverCrashExtra;
module.exports.leftoverCrashIdentity = leftoverCrashIdentity;
module.exports.startLeftoverCrashReporter = startLeftoverCrashReporter;
module.exports.writeCrashReport = writeCrashReport;
