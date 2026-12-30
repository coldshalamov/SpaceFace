// S10 (NIGHT-2): stale quit/startup handlers must not survive a reload or a destroyed
// renderer. Fake Electron harness modeled on test/electron-shell-lifecycle.test.mjs
// (makeEmitter/loadMain/dwellAtTitle shapes copied from that rig; it is read, not edited).
//
// Derived before-counts used below (electron/main.cjs, createWindow quit section):
// - 'spaceface:quit-prepared' ipcMain listener: registered once per window creation,
//   removed from the win 'closed' cleanup -> 1 while the window lives, 0 after close.
// - quitContents 'did-navigate' / 'destroyed' listeners: the single retire funnel
//   (retireStalePageHandlers) -> exactly 1 each for the window's lifetime, no growth
//   across reloads because registration happens at createWindow, not per page load.
// - quit token: monotonic; a preparation sends ++quitToken, interruption increments it
//   again, so a stale reply token can never equal a fresh preparation's token.
// - 'before-quit-for-update' on electron.autoUpdater: 0 until a {ok:true} install reply
//   arms it with .once(), then 1 until it fires or clearPreparedUpdateQuit removes it.
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MAIN_PATH = path.join(ROOT, 'electron', 'main.cjs');
const SHELL_TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s10-'));
process.on('exit', () => { try { fs.rmSync(SHELL_TMP, { recursive: true, force: true }); } catch {} });
const CHANNEL = 'spaceface:shell-lifecycle';
const windowStateModule = createRequire(import.meta.url)('../electron/windowState.cjs');
const { configureAutoUpdate } = createRequire(import.meta.url)('../electron/autoUpdate.cjs');

function emitter(base = {}) {
  const listeners = new Map();
  return Object.assign(base, {
    on(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
      return this;
    },
    once(type, listener) {
      // Mirror Node/Electron: removeListener(type, original) must find the wrapper,
      // otherwise clearPreparedUpdateQuit could never disarm an armed updater quit.
      const wrapped = (...args) => {
        listeners.get(type)?.delete(wrapped);
        listener(...args);
      };
      wrapped.listener = listener;
      return this.on(type, wrapped);
    },
    removeListener(type, listener) {
      const set = listeners.get(type);
      if (!set) return;
      for (const stored of [...set]) {
        if (stored === listener || stored.listener === listener) set.delete(stored);
      }
    },
    emit(type, ...args) {
      for (const listener of [...(listeners.get(type) || [])]) listener(...args);
    },
    listenerCount(type) { return listeners.get(type)?.size || 0; },
  });
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

async function dwellAtTitle(h, ticks = 2) {
  for (let i = 0; i < ticks; i += 1) {
    for (const poll of h.updatePolls) if (!poll.cleared) poll.fn();
    await settle();
  }
}

async function loadMain({
  updateDialogResponse = null,
  updaterWillQuit = true,
} = {}) {
  const windows = [];
  const commands = [];
  const receipts = [];
  const quitRequests = [];
  const nativeUpdater = emitter();
  const updater = emitter({
    installs: 0,
    checks: 0,
    checkForUpdates() { this.checks += 1; },
    quitAndInstall() {
      this.installs += 1;
      if (!updaterWillQuit) return;
      setImmediate(() => {
        nativeUpdater.emit('before-quit-for-update');
        app.quit();
      });
    },
  });
  const timers = [];
  const titleState = { atTitle: true };
  const updatePolls = [];
  const serverStats = { created: 0, listens: 0, quits: 0, exits: [] };
  const dialog = {
    messageCalls: [],
    async showMessageBox(parent, options) {
      this.messageCalls.push({ parent, options });
      return { response: options?.title === 'Update ready' ? updateDialogResponse : 0 };
    },
  };
  const ipcMain = emitter();
  const ipcHandlers = new Map();
  ipcMain.handle = (channel, handler) => { ipcHandlers.set(channel, handler); };
  const powerMonitor = emitter();
  const crashReporter = { starts: [], start(options) { this.starts.push(options); } };
  const app = emitter({
    isPackaged: updateDialogResponse !== null,
    commandLine: { appendSwitch() {} },
    disableHardwareAcceleration() {},
    getAppMetrics() { return []; },
    getPath(name) { return path.join(SHELL_TMP, `.electron-${name}`); },
    getVersion() { return '0.0.0-test'; },
    requestSingleInstanceLock() { return true; },
    whenReady() { return Promise.resolve(); },
    quit() {
      serverStats.quits += 1;
      this.emit('before-quit');
      if (this.isPackaged) for (const win of windows) if (!win.destroyed) win.close();
    },
    exit(code) {
      serverStats.exits.push(code);
      throw new Error(`unexpected app.exit(${code})`);
    },
  });

  function FakeBrowserWindow(options) {
    let currentUrl = 'about:blank';
    const webContents = emitter({
      destroyed: false,
      windowOpenHandler: null,
      session: {
        setPermissionCheckHandler() {},
        setPermissionRequestHandler() {},
      },
      isDestroyed() { return this.destroyed; },
      getOSProcessId() { return 42; },
      getURL() { return currentUrl; },
      async executeJavaScript() { return titleState.atTitle; },
      setWindowOpenHandler(handler) { this.windowOpenHandler = handler; },
      send(channel, command) {
        if (channel === 'spaceface:prepare-quit') { quitRequests.push(command); return; }
        assert.equal(channel, CHANNEL);
        commands.push(command);
      },
    });
    const win = emitter({
      options,
      webContents,
      visible: false,
      minimized: false,
      focused: false,
      destroyed: false,
      loadRequests: [],
      fullscreen: options?.fullscreen === true,
      isFullScreen() { return this.fullscreen; },
      setFullScreen(val) { this.fullscreen = !!val; },
      removeMenu() {},
      isDestroyed() { return this.destroyed; },
      isVisible() { return this.visible; },
      isMinimized() { return this.minimized; },
      isFocused() { return this.focused; },
      show() { this.visible = true; this.emit('show'); },
      hide() { this.visible = false; this.emit('hide'); },
      minimize() { this.minimized = true; this.emit('minimize'); },
      restore() { this.minimized = false; this.visible = true; this.emit('restore'); },
      focus() { this.focused = true; this.visible = true; this.emit('focus'); },
      blur() { this.focused = false; this.emit('blur'); },
      close() {
        let prevented = false;
        this.emit('close', { preventDefault() { prevented = true; } });
        if (prevented) return;
        this.destroyed = true;
        webContents.destroyed = true;
        this.emit('closed');
      },
      async loadURL(url) {
        this.loadedUrl = url;
        this.loadRequests.push(url);
        currentUrl = url;
        webContents.emit('did-finish-load');
        this.emit('ready-to-show');
      },
    });
    webContents.loadURL = (url) => win.loadURL(url);
    windows.push(win);
    return win;
  }
  FakeBrowserWindow.getAllWindows = () => windows.filter((win) => !win.destroyed);

  function createGameServer() {
    serverStats.created += 1;
    return emitter({
      listen(port, _host, callback) {
        serverStats.listens += 1;
        this.port = port;
        callback();
      },
      address() { return { port: this.port }; },
      close(callback) { callback(); },
    });
  }

  const sandbox = {
    __dirname: path.join(ROOT, 'electron'),
    console,
    setTimeout(callback, delay) {
      const timer = { callback, delay, cleared: false, unref() {} };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
    URL,
    module: { exports: {} },
    exports: {},
    process: {
      env: { SPACEFACE_DEV_SIM_WORKER_BUNDLE: '0' },
      platform: 'win32',
      execPath: path.join(ROOT, 'electron.exe'),
      resourcesPath: path.join(ROOT, 'resources'),
      versions: { electron: '43.2.0', chrome: '150.0.7871.129', node: '24.18.0', v8: '15.0.0' },
    },
    require(specifier) {
      if (specifier === 'electron') {
        return { app, BrowserWindow: FakeBrowserWindow, powerMonitor, ipcMain, dialog, crashReporter, autoUpdater: nativeUpdater };
      }
      if (specifier === 'http') return { get() { throw new Error('unexpected HTTP probe'); } };
      if (specifier === 'path') return path;
      if (specifier === 'fs') return fs;
      if (specifier === 'node:os') return { constants: os.constants, setPriority() {} };
      if (specifier === './releaseIdentity.cjs') {
        return {
          resolveReleaseIdentity() {
            return Object.freeze({ version: '0.0.0-test', build: 'test-build', packaged: false, source: 'dev' });
          },
          publicBuildInfo() {
            return Object.freeze({ version: '0.0.0-test', build: 'test-build', packaged: false, channel: 'dev' });
          },
        };
      }
      if (specifier === './autoUpdate.cjs') {
        if (updateDialogResponse !== null) {
          return {
            configureAutoUpdate(options) {
              return configureAutoUpdate({
                ...options,
                updaterModule: { autoUpdater: updater },
                schedule: {
                  setInterval(fn) { const handle = { fn, cleared: false, unref() {} }; updatePolls.push(handle); return handle; },
                  clearInterval(handle) { handle.cleared = true; },
                },
              });
            },
          };
        }
        return { configureAutoUpdate() { return { enabled: false, reason: 'test-disabled' }; } };
      }
      if (specifier === './windowState.cjs') return windowStateModule;
      if (specifier === './cacheSwitches.cjs' || specifier === './sessionLog.cjs') return createRequire(MAIN_PATH)(specifier);
      if (specifier === './steamworks.cjs') {
        return {
          ACHIEVEMENT_UNLOCK_CHANNEL: 'spaceface:achievement-unlock',
          STEAM_STATUS_CHANNEL: 'spaceface:steam-status',
          DISTRIBUTION_STEAM: 'steam',
          DISTRIBUTION_DIRECT: 'direct',
          resolveDistribution() { return 'direct'; },
          createSteamworksAdapter() {
            return Object.freeze({
              distribution: 'direct',
              init() { return Object.freeze({ available: false, reason: 'test-no-steam' }); },
              enableOverlay() { return { enabled: false, reason: 'not-steam-distribution' }; },
              unlockAchievement(payload) {
                return { ok: false, available: false, reason: 'test-no-steam', id: payload && payload.id };
              },
              publicStatus() {
                return { available: false, reason: 'test-no-steam', distribution: 'direct', achievements: 0, cloud: null };
              },
            });
          },
        };
      }
      if (specifier === '../scripts/lib/gameServer.cjs') return { createGameServer };
      if (specifier === '../scripts/lib/userContentStore.cjs') {
        return { resolveMountedUserContentDir() { return null; } };
      }
      if (specifier === '../scripts/lib/saveFileHost.cjs') return createRequire(MAIN_PATH)(specifier);
      if (specifier === '../scripts/lib/electronLaunchProtocol.cjs') {
        return {
          ELECTRON_STARTUP_TIMEOUT_MS: 90_000,
          appendLaunchReceipt(_receiptPath, status, details) { receipts.push({ status, details }); },
          isAllowedElectronListenerPort() { return true; },
          isAssetPreloadFailureMessage(message) { return /authored preload failed/i.test(String(message || '')); },
          resolveElectronLaunchConfig() {
            return {
              isolatedEvidence: false,
              port: 41788,
              userDataDir: path.join(SHELL_TMP, '.tmp-electron-s10'),
              lockNamespace: 'player',
            };
          },
          resolveWebRoot({ projectRoot }) { return projectRoot; },
        };
      }
      if (specifier === './workshopMods.cjs') {
        return {
          WORKSHOP_STATUS_CHANNEL: 'spaceface:workshop-status',
          WORKSHOP_PUBLISH_CHANNEL: 'spaceface:workshop-publish',
          WORKSHOP_SYNC_CHANNEL: 'spaceface:workshop-sync',
          createWorkshopBridge() {
            return {
              status() { return { available: false, reason: 'test-no-steam', items: 0 }; },
              publishMod(payload) {
                return { ok: false, available: false, reason: 'test-no-steam', modId: payload?.modId ?? null };
              },
              syncSubscribed() { return { ok: false, available: false, reason: 'test-no-steam', synced: 0 }; },
            };
          },
        };
      }
      throw new Error(`unexpected require: ${specifier}`);
    },
  };

  vm.runInNewContext(readFileSync(MAIN_PATH, 'utf8'), sandbox, { filename: MAIN_PATH });
  await settle();
  assert.equal(windows.length, 1);
  return {
    app, ipcMain, dialog, win: windows[0], windows, commands, receipts,
    serverStats, updater, nativeUpdater, quitRequests, timers, updatePolls,
  };
}

const reply = (h, token, result, sender = h.win.webContents) => {
  h.ipcMain.emit('spaceface:quit-prepared', { sender }, token, result);
};
const quitDeadline = (h) => h.timers.find((timer) => timer.delay === 30_000 && !timer.cleared);
const refusals = (h) => h.dialog.messageCalls.filter(({ options }) => options.title === 'Save not finished');

test('(i) close-then-reload: pending quit settles failure-shaped once, handlers stay single, retry registers fresh', async () => {
  // Before-counts: quit-prepared ipc listener 1 (once per window), did-navigate 1,
  // destroyed 1 (the retire funnel), quitRequests 0, refusal dialogs 0.
  const h = await loadMain();
  assert.equal(h.ipcMain.listenerCount('spaceface:quit-prepared'), 1);
  assert.equal(h.win.webContents.listenerCount('did-navigate'), 1);
  assert.equal(h.win.webContents.listenerCount('destroyed'), 1);

  h.win.close();
  assert.equal(h.win.destroyed, false, 'ordinary close waits for the save owner');
  assert.equal(h.quitRequests.length, 1);
  const [oldToken] = h.quitRequests;
  const deadline = quitDeadline(h);
  assert.ok(deadline, 'the pending quit carries the 30s save deadline');

  // Reload: the old document commits away. The funnel abandons the preparation.
  h.win.webContents.emit('did-navigate', {}, 'http://127.0.0.1:41788/');
  assert.equal(deadline.cleared, true, 'reload clears the pending quit deadline');
  assert.equal(h.win.destroyed, false, 'reload does not close the window');
  assert.equal(h.quitRequests.length, 1, 'reload sends no new prepare-quit');
  assert.equal(refusals(h).length, 0, 'interruption is silent: no success, no refusal dialog');
  assert.equal(h.ipcMain.listenerCount('spaceface:quit-prepared'), 1, 'reload adds no ipc listener');
  assert.equal(h.win.webContents.listenerCount('did-navigate'), 1, 'reload adds no navigate listener');
  assert.equal(h.win.webContents.listenerCount('destroyed'), 1, 'reload adds no destroyed listener');

  h.win.webContents.emit('did-finish-load');
  reply(h, oldToken, { ok: true });
  await settle();
  assert.equal(h.win.destroyed, false, 'late success from the old page settles nothing');
  assert.equal(h.quitRequests.length, 1);

  h.win.close();
  assert.equal(h.quitRequests.length, 2, 'the retry registers a fresh preparation');
  assert.notEqual(h.quitRequests[1], oldToken, 'fresh token differs from the retired token');
  reply(h, h.quitRequests[1], { ok: true });
  assert.equal(h.win.destroyed, true, 'the fresh token finishes the close');
  assert.equal(h.ipcMain.listenerCount('spaceface:quit-prepared'), 0, 'closed cleanup removes the ipc listener');
});

test('(i) destroyed renderer: same retire funnel abandons the pending quit, retry usable', async () => {
  const h = await loadMain();
  h.win.close();
  assert.equal(h.quitRequests.length, 1);
  const [oldToken] = h.quitRequests;
  const deadline = quitDeadline(h);
  assert.ok(deadline);

  h.win.webContents.emit('destroyed');
  assert.equal(deadline.cleared, true, 'destroyed clears the pending quit deadline');
  assert.equal(refusals(h).length, 0);
  reply(h, oldToken, { ok: true });
  await settle();
  assert.equal(h.win.destroyed, false, 'late success after destroy settles nothing');

  h.win.close();
  assert.equal(h.quitRequests.length, 2, 'retry after destroy sends a fresh token');
  reply(h, h.quitRequests[1], { ok: true });
  assert.equal(h.win.destroyed, true);
});

test('(ii) recovery cancel: cancelling the gone dialog leaves no recovery intent, retry completes as ordinary', async () => {
  // Before-counts: quitRequests 0; the first renderer death auto-reloads (creates no
  // quit preparation), the second death within the window opens the gone dialog once.
  const h = await loadMain();
  h.dialog.showMessageBox = async (...args) => {
    const options = args[args.length - 1];
    h.dialog.messageCalls.push({ parent: args.length > 1 ? args[0] : undefined, options });
    // Cancel: a numeric answer that is neither Reload (0) nor Quit (1).
    if ((options.buttons || []).includes('Quit')) return { response: 99 };
    return { response: 0 };
  };
  h.win.webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  await settle();
  assert.equal(h.win.loadRequests.length, 2, 'first death auto-reloads once');
  h.win.webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  await settle();
  const goneDialogs = h.dialog.messageCalls.filter(({ options }) => (options.buttons || []).includes('Quit'));
  assert.equal(goneDialogs.length, 1, 'second death offers Reload/Quit once');
  assert.equal(h.quitRequests.length, 0, 'cancel never starts a quit preparation');
  assert.equal(h.win.destroyed, false);

  // Retry is ordinary: the deadline refuses instead of escaping, then a fresh close completes.
  h.win.close();
  assert.equal(h.quitRequests.length, 1);
  const deadline = quitDeadline(h);
  assert.ok(deadline);
  deadline.callback();
  await settle();
  assert.equal(h.win.destroyed, false, 'no stuck recovery escape after cancel');
  assert.equal(refusals(h).length, 1, 'ordinary deadline refuses with Save not finished');
  h.win.close();
  assert.equal(h.quitRequests.length, 2, 'second quit completes the retry path');
  reply(h, h.quitRequests[1], { ok: true });
  assert.equal(h.win.destroyed, true);
});

test('(iii) deadline: timeout never implies success and a late same-page success settles nothing further', async () => {
  // Before-counts: quitRequests 0, refusals 0, installs n/a (unpackaged harness).
  const h = await loadMain();
  h.win.close();
  const [token] = h.quitRequests;
  const deadline = quitDeadline(h);
  assert.ok(deadline, 'ordinary close carries the 30s deadline');
  deadline.callback();
  await settle();
  assert.equal(h.win.destroyed, false, 'timeout must not close as if saved');
  assert.equal(refusals(h).length, 1, 'deadline settles failure-shaped via the refusal');

  reply(h, token, { ok: true });
  await settle();
  assert.equal(h.win.destroyed, false, 'late success after deadline settles nothing');
  assert.equal(refusals(h).length, 1, 'exactly one settlement (the refusal)');

  h.win.close();
  assert.equal(h.quitRequests.length, 2, 'retry sends a new token');
  reply(h, h.quitRequests[1], { ok: true });
  assert.equal(h.win.destroyed, true, 'fresh preparation can still finish');
});

test('(iv) late success from the old page after reload never authorizes the updater', async () => {
  // Before-counts: installs 0; the update offer at title starts one install
  // preparation (quitRequests 1) and arms before-quit-for-update 0 times until ok.
  const h = await loadMain({ updateDialogResponse: 0 });
  const replyInstall = (token, result) => reply(h, token, result);
  h.updater.emit('update-downloaded', { version: '0.2.0' });
  await dwellAtTitle(h);
  assert.equal(h.quitRequests.length, 1, 'update offer starts one install preparation');
  assert.equal(h.updater.installs, 0);
  assert.equal(h.nativeUpdater.listenerCount('before-quit-for-update'), 0);
  const [oldToken] = h.quitRequests;

  h.win.webContents.emit('did-navigate', {}, 'http://127.0.0.1:41788/');
  h.win.webContents.emit('did-finish-load');
  replyInstall(oldToken, { ok: true });
  await settle();
  assert.equal(h.updater.installs, 0, 'stale old-page success must not authorize install');
  assert.equal(h.win.destroyed, false);
  assert.equal(h.nativeUpdater.listenerCount('before-quit-for-update'), 0);

  // A fresh offer on the new page still authorizes exactly once.
  h.updater.emit('update-downloaded', { version: '0.2.1' });
  await dwellAtTitle(h);
  assert.equal(h.quitRequests.length, 2);
  replyInstall(h.quitRequests[1], { ok: true });
  await settle();
  assert.equal(h.updater.installs, 1);
});

test('(iv) armed before-quit-for-update from the old page is cleared on reload', async () => {
  // Before-counts: after an ok install reply with a non-confirming updater,
  // before-quit-for-update listenerCount is 1 (armed once) and installs is 1.
  const h = await loadMain({ updateDialogResponse: 0, updaterWillQuit: false });
  h.updater.emit('update-downloaded', { version: '0.2.0' });
  await dwellAtTitle(h);
  assert.equal(h.quitRequests.length, 1);
  reply(h, h.quitRequests[0], { ok: true });
  await settle();
  assert.equal(h.updater.installs, 1, 'install() ran on the ok reply');
  assert.equal(h.win.destroyed, false, 'non-confirming updater leaves the window open');
  assert.equal(h.nativeUpdater.listenerCount('before-quit-for-update'), 1, 'prepared quit handler armed');

  h.win.webContents.emit('did-navigate', {}, 'http://127.0.0.1:41788/');
  assert.equal(
    h.nativeUpdater.listenerCount('before-quit-for-update'), 0,
    'reload disarms the old page\'s prepared updater quit',
  );
  h.nativeUpdater.emit('before-quit-for-update');
  await settle();

  h.win.close();
  assert.equal(h.win.destroyed, false, 'stale updater fire must not bypass the new page save');
  assert.equal(h.quitRequests.length, 2, 'normal close after reload needs a fresh save preparation');
  reply(h, h.quitRequests[1], { ok: true });
  assert.equal(h.win.destroyed, true);
});

test('(v) startup handlers after reload: stale gone/paint signals settle nothing startup-owned', async () => {
  // Before-counts: window-ready receipts 1, startup-failed 0, exits [], startup
  // timers (90s) all cleared by showReadyWindow at first ready.
  const h = await loadMain();
  assert.equal(h.receipts.filter(({ status }) => status === 'window-ready').length, 1);
  assert.ok(h.timers.filter((timer) => timer.delay === 90_000).every((timer) => timer.cleared));

  h.win.webContents.emit('did-navigate', {}, 'http://127.0.0.1:41788/');
  h.win.webContents.emit('did-finish-load');
  h.win.emit('ready-to-show');
  h.win.webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  await settle();

  assert.deepEqual(h.serverStats.exits, [], 'stale startup gone must not fail startup');
  assert.equal(h.receipts.filter(({ status }) => status === 'startup-failed').length, 0);
  assert.equal(
    h.receipts.filter(({ status }) => status === 'canonical-navigation-retry').length, 0,
    'no startup retry is spent on a post-load signal',
  );
  assert.equal(
    h.receipts.filter(({ status }) => status === 'window-ready').length, 1,
    'a second ready-to-show after reload does not re-publish readiness',
  );
  assert.equal(h.win.destroyed, false);
});

test('(vi) success parity: normal quit success and updater authorization unchanged', async () => {
  const h = await loadMain();
  h.win.close();
  assert.equal(h.quitRequests.length, 1);
  reply(h, h.quitRequests[0], { ok: true });
  assert.equal(h.win.destroyed, true, 'ok reply finishes the ordinary close');
  assert.equal(refusals(h).length, 0, 'no refusal on success');
  assert.equal(h.ipcMain.listenerCount('spaceface:quit-prepared'), 0, 'closed cleanup removes the ipc listener');

  const u = await loadMain({ updateDialogResponse: 0 });
  u.updater.emit('update-downloaded', { version: '0.2.0' });
  await dwellAtTitle(u);
  assert.equal(u.quitRequests.length, 1);
  reply(u, u.quitRequests[0], { ok: true });
  await settle();
  assert.equal(u.updater.installs, 1, 'ok install reply authorizes the updater exactly once');
  assert.equal(u.win.destroyed, true, 'updater closes using the received save');
  assert.equal(refusals(u).length, 0);
});
