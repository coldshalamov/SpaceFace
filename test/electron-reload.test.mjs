// Reload deadline (fh2-show-reload-deadline): every renderer reload — the automatic one and the
// ones the player picks in the Reload dialogs — carries a deadline, so a load that never settles
// surfaces as a failed restart instead of a dark window. A GPU process lost while a reload is
// loading keeps its retry: whatever the load then does (succeed, abort, or time out), the paired
// death is reported to the player instead of being dropped with the attempt.
// Drives electron/main.cjs inside a vm sandbox with mocked electron, a fake clock and fake
// timers, like test/electron-shell-resilience.test.mjs. Electron itself is never launched.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MAIN_PATH = path.join(ROOT, 'electron', 'main.cjs');
const realRequire = createRequire(MAIN_PATH);
const EPOCH = Date.parse('2026-10-22T12:00:00.000Z');
const RELOAD_DEADLINE_MS = 90_000; // ELECTRON_STARTUP_TIMEOUT_MS in the fake launch protocol below
const QUIT_SAVE_DEADLINE_MS = 30_000; // QUIT_SAVE_DEADLINE_MS in electron/main.cjs

function emitter(base = {}) {
  const listeners = new Map();
  return Object.assign(base, {
    on(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
      return this;
    },
    once(type, listener) {
      const wrapped = (...args) => {
        listeners.get(type)?.delete(wrapped);
        listener(...args);
      };
      return this.on(type, wrapped);
    },
    emit(type, ...args) {
      for (const listener of [...(listeners.get(type) || [])]) listener(...args);
    },
    removeListener(type, listener) { listeners.get(type)?.delete(listener); },
  });
}

async function settle(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

function makeFakeDate(clock) {
  return class FakeDate extends Date {
    constructor(...args) {
      if (args.length) super(...args);
      else super(clock.now);
    }

    static now() { return clock.now; }
  };
}

// loadPlan entries, one per loadURL call: 'resolve' (default), 'hang' (never settles until the
// test settles it through pendingLoads), or an Error to reject with.
async function loadShell({ dialogResponses = [], loadPlan = [] } = {}) {
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'sf-reload-'));
  const paths = {
    userData: path.join(tmpRoot, 'userData'),
    exe: path.join(tmpRoot, 'electron.exe'),
  };
  const clock = { now: EPOCH };
  const events = [];
  const receipts = [];
  const timers = [];
  const windows = [];
  const pendingLoads = [];
  const plan = [...loadPlan];
  const quits = { count: 0 };

  const dialog = {
    messageBoxes: [],
    responses: [...dialogResponses],
    async showMessageBox(...args) {
      const options = args[args.length - 1];
      events.push('showMessageBox');
      this.messageBoxes.push({ options, parented: args.length > 1 });
      const response = this.responses.length ? this.responses.shift() : 1;
      return { response, checkboxChecked: false };
    },
  };

  const processEvents = emitter({
    env: { SPACEFACE_BUILD_HASH: 'cafe1234beef', SPACEFACE_DEV_SIM_WORKER_BUNDLE: '0' },
    platform: 'win32',
    execPath: paths.exe,
    resourcesPath: path.join(tmpRoot, 'resources'),
    versions: { electron: '43.2.0', chrome: '150.0.0', node: '24.18.0', v8: '15.0.0' },
    pid: 4242,
    uptime() { return 12; },
    exit() {},
    exitCodes: [],
  });

  const powerMonitor = emitter();
  const ipcMain = emitter({ handle() {} });
  const app = emitter({
    isPackaged: false,
    commandLine: { appendSwitch() {} },
    disableHardwareAcceleration() {},
    getVersion() { return '0.0.0-test'; },
    getPath(name) { return paths[name] || path.join(tmpRoot, `.electron-${name}`); },
    setPath(name, value) { paths[name] = value; },
    requestSingleInstanceLock() { return true; },
    whenReady() { return Promise.resolve(); },
    getAppMetrics() { return []; },
    quit() {
      quits.count += 1;
      events.push('app.quit');
      this.emit('before-quit');
      for (const win of windows) if (!win.destroyed) win.close();
    },
    exit() {},
  });

  function FakeBrowserWindow(options) {
    const webContents = emitter({
      destroyed: false,
      session: { setPermissionCheckHandler() {}, setPermissionRequestHandler() {} },
      isDestroyed() { return this.destroyed; },
      isCrashed() { return false; },
      getURL() { return this.url || 'about:blank'; },
      setWindowOpenHandler() {},
      sent: [],
      send(...args) { this.sent.push(args); },
      forcefullyCrashRenderer() { events.push('forcefullyCrashRenderer'); },
    });
    const win = emitter({
      options,
      webContents,
      loads: [],
      destroyed: false,
      visible: false,
      fullscreen: options?.fullscreen === true,
      isFullScreen() { return this.fullscreen; },
      setFullScreen(value) { this.fullscreen = !!value; },
      removeMenu() {},
      isDestroyed() { return this.destroyed; },
      isVisible() { return this.visible; },
      isMinimized() { return false; },
      isFocused() { return true; },
      show() { this.visible = true; },
      showInactive() { this.visible = true; },
      focus() {},
      close() {
        let prevented = false;
        this.emit('close', { preventDefault() { prevented = true; } });
        if (prevented) return;
        this.destroyed = true;
        webContents.destroyed = true;
        this.emit('closed');
      },
      loadURL(url) {
        events.push('loadURL');
        this.loads.push(url);
        webContents.url = url;
        const step = plan.length ? plan.shift() : 'resolve';
        if (step === 'hang') {
          return new Promise((resolvePromise, rejectPromise) => {
            pendingLoads.push({
              url,
              resolve() {
                webContents.emit('did-finish-load');
                win.emit('ready-to-show');
                resolvePromise();
              },
              reject(error) { rejectPromise(error); },
            });
          });
        }
        if (step instanceof Error) return Promise.reject(step);
        webContents.emit('did-finish-load');
        win.emit('ready-to-show');
        return Promise.resolve();
      },
    });
    webContents.loadURL = (url) => win.loadURL(url);
    windows.push(win);
    return win;
  }
  FakeBrowserWindow.getAllWindows = () => windows.filter((win) => !win.destroyed);

  const electronApi = {
    app,
    BrowserWindow: FakeBrowserWindow,
    powerMonitor,
    ipcMain,
    crashReporter: { start() {} },
    dialog,
  };

  const sandbox = {
    __dirname: path.join(ROOT, 'electron'),
    console: { ...console, log() {}, error() {} },
    URL,
    Date: makeFakeDate(clock),
    setTimeout(fn, ms) {
      const timer = { fn, ms, cleared: false, unref() {} };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
    module: { exports: {} },
    exports: {},
    process: processEvents,
    require(specifier) {
      if (specifier === 'electron') return electronApi;
      if (specifier === '../scripts/lib/gameServer.cjs') {
        return {
          createGameServer() {
            return emitter({
              listen(port, _host, callback) {
                this.port = port;
                callback();
              },
              address() { return { port: this.port }; },
              close(callback) { callback(); },
            });
          },
        };
      }
      if (specifier === '../scripts/lib/playerSaveStore.cjs') {
        return {
          LOCAL_STORAGE_DUMP_SOURCE: '({})',
          PLAYER_STORE_ORIGIN_ROUTE: '/__spaceface_player_store/origin',
          resolvePlayerSaveDir() { return path.join(tmpRoot, 'player-saves'); },
          writePlayerStoreKeysSync() { return {}; },
        };
      }
      if (specifier === '../scripts/lib/electronLaunchProtocol.cjs') {
        return {
          ELECTRON_STARTUP_TIMEOUT_MS: RELOAD_DEADLINE_MS,
          appendLaunchReceipt(_receiptPath, status, details) { receipts.push({ status, details }); },
          isAllowedElectronListenerPort() { return true; },
          isAssetPreloadFailureMessage() { return false; },
          async probeSpaceFacePort() { return true; },
          resolveElectronLaunchConfig() {
            return {
              isolatedEvidence: false,
              port: 41788,
              userDataDir: paths.userData,
              lockNamespace: 'player',
            };
          },
          resolveWebRoot({ projectRoot }) { return projectRoot; },
        };
      }
      return realRequire(specifier);
    },
  };

  vm.runInNewContext(readFileSync(MAIN_PATH, 'utf8'), sandbox, { filename: MAIN_PATH });
  await settle();

  const harness = {
    app, dialog, events, receipts, timers, windows, pendingLoads, quits, clock,
    win: windows[0],
    // Reload deadlines armed since `mark` (a timers.length snapshot), still live.
    liveDeadlinesSince(mark) {
      return timers.slice(mark).filter((timer) => timer.ms === RELOAD_DEADLINE_MS && !timer.cleared);
    },
    crashRenderer(reason = 'crashed') {
      windows[0].webContents.emit('render-process-gone', {}, { reason, exitCode: 1 });
    },
    loseGpuProcess() {
      app.emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed', exitCode: 1 });
    },
    cleanup() { rmSync(tmpRoot, { recursive: true, force: true }); },
  };
  return harness;
}

test('the Reload picked after a timed-out automatic reload carries its own deadline', async () => {
  const h = await loadShell({ dialogResponses: [0, 1], loadPlan: ['resolve', 'hang', 'hang'] });
  try {
    const { win } = h;
    assert.equal(win.loads.length, 1, 'first load settled and recovery is armed');

    // First death: one automatic reload, which hangs (never settles).
    let mark = h.timers.length;
    h.crashRenderer();
    await settle();
    assert.equal(win.loads.length, 2, 'automatic reload started');
    const firstDeadline = h.liveDeadlinesSince(mark);
    assert.equal(firstDeadline.length, 1, 'the automatic reload has a deadline');

    // The deadline fires: the player is asked Reload / Quit instead of facing a dark window.
    firstDeadline[0].fn();
    await settle();
    assert.equal(h.dialog.messageBoxes.length, 1, 'timeout asks the player');
    assert.deepEqual([...h.dialog.messageBoxes[0].options.buttons], ['Reload', 'Quit']);

    // Reload (the default answer) starts a second load, which also hangs.
    assert.equal(win.loads.length, 3, 'Reload started a fresh load');
    const secondDeadline = h.liveDeadlinesSince(mark).filter((timer) => timer !== firstDeadline[0]);
    assert.equal(secondDeadline.length, 1,
      'the manual Reload carries its own deadline too — a hanging second load must not hang forever');

    // Its deadline fires: the player is asked again, and Quit leaves.
    secondDeadline[0].fn();
    await settle();
    assert.equal(h.dialog.messageBoxes.length, 2, 'second timeout asks again');
    assert.equal(h.quits.count, 1, 'Quit leaves the app');
    assert.equal(win.loads.length, 3, 'no further load after Quit');
  } finally {
    h.cleanup();
  }
});

test('a GPU process lost during a reload that still loads keeps its retry', async () => {
  const h = await loadShell({ dialogResponses: [1], loadPlan: ['resolve', 'hang'] });
  try {
    const { win } = h;
    h.crashRenderer();
    await settle();
    assert.equal(win.loads.length, 2, 'automatic reload is loading');

    h.loseGpuProcess();
    await settle();
    assert.equal(h.dialog.messageBoxes.length, 0, 'the paired loss waits for the load to settle');
    assert.equal(win.loads.length, 2, 'no second load started under the hanging one');

    // The load succeeds anyway. The GPU death under it is not dropped with the attempt:
    // the player gets the Reload / Quit choice for that death.
    assert.equal(h.pendingLoads.length, 1);
    h.pendingLoads[0].resolve();
    await settle();
    assert.equal(h.dialog.messageBoxes.length, 1, 'the paired GPU loss keeps its retry');
    assert.deepEqual([...h.dialog.messageBoxes[0].options.buttons], ['Reload', 'Quit']);
    assert.equal(h.quits.count, 1, 'Quit (the queued answer) leaves the app');
  } finally {
    h.cleanup();
  }
});

test('a GPU process lost during a reload that aborts keeps its retry', async () => {
  const h = await loadShell({ dialogResponses: [1], loadPlan: ['resolve', 'hang'] });
  try {
    const { win } = h;
    h.crashRenderer();
    await settle();
    assert.equal(win.loads.length, 2, 'automatic reload is loading');

    h.loseGpuProcess();
    await settle();

    // The GPU death aborts the load. ERR_ABORTED alone reads as "superseded" and is ignored;
    // paired with the GPU loss it is a failed restart the player must be asked about.
    const aborted = Object.assign(new Error('navigation aborted'), { code: 'ERR_ABORTED' });
    h.pendingLoads[0].reject(aborted);
    await settle();
    assert.equal(h.dialog.messageBoxes.length, 1, 'paired loss is not ignored as superseded');
    assert.deepEqual([...h.dialog.messageBoxes[0].options.buttons], ['Reload', 'Quit']);
    assert.equal(h.quits.count, 1, 'Quit (the queued answer) leaves the app');
  } finally {
    h.cleanup();
  }
});

test('a paired GPU and renderer loss at startup spends only the one retry', async () => {
  const h = await loadShell({ loadPlan: ['hang', 'hang'] });
  try {
    const { win } = h;
    assert.equal(win.loads.length, 1, 'first navigation is loading');

    // The GPU process is lost during the first navigation: the one retry starts.
    h.loseGpuProcess();
    await settle();
    assert.equal(win.loads.length, 2, 'the retry navigation started');

    // The original renderer's paired exit arrives after the retry started. It belongs to the
    // navigation that already failed, so it must not reject the replacement attempt.
    h.crashRenderer();
    await settle();
    assert.equal(win.loads.length, 2, 'no further navigation');
    assert.equal(h.dialog.messageBoxes.length, 0, 'no failure dialog while the retry loads');

    // The replacement loads: startup succeeds on the retry.
    assert.equal(h.pendingLoads.length, 2);
    h.pendingLoads[1].resolve();
    await settle();
    assert.equal(win.loads.length, 2, 'the retry is the last navigation');
    assert.ok(!h.receipts.some(({ status }) => status === 'startup-failed'), 'launch did not fail after the retry');
    assert.ok(h.receipts.some(({ status }) => status === 'window-ready'), 'the retry opened the window');
  } finally {
    h.cleanup();
  }
});

test('the original renderer exit after a GPU-triggered reload earns no failure dialog', async () => {
  const h = await loadShell({});
  try {
    const { win } = h;
    assert.equal(win.loads.length, 1, 'first load settled and recovery is armed');

    // The GPU dies first and starts the automatic reload, which loads. The original
    // renderer's paired exit follows before the reload settles.
    h.loseGpuProcess();
    h.crashRenderer();
    await settle();

    assert.equal(win.loads.length, 2, 'one automatic reload, to the canonical route');
    assert.equal(win.loads[1], win.loads[0]);
    assert.equal(h.dialog.messageBoxes.length, 0, 'a loaded replacement earns no Reload / Quit dialog');
    assert.equal(h.quits.count, 0, 'the game carries on');
  } finally {
    h.cleanup();
  }
});

test('Quit from a failed replacement closes the window when the save handoff deadline expires', async () => {
  const h = await loadShell({ dialogResponses: [1], loadPlan: ['resolve', 'hang'] });
  try {
    const { win } = h;
    h.crashRenderer();
    await settle();
    assert.equal(win.loads.length, 2, 'automatic reload is loading');

    // Its deadline fires: the player is asked, and picks Quit.
    const reloadDeadline = h.timers.find((timer) => timer.ms === RELOAD_DEADLINE_MS && !timer.cleared);
    assert.ok(reloadDeadline, 'the automatic reload has a deadline');
    reloadDeadline.fn();
    await settle();
    assert.equal(h.dialog.messageBoxes.length, 1, 'failed replacement asks the player');
    assert.equal(h.quits.count, 1, 'Quit leaves the app');
    assert.equal(win.destroyed, false, 'the replacement page still owes a save acknowledgement');

    const prepare = win.webContents.sent.find(([channel]) => channel === 'spaceface:prepare-quit');
    assert.ok(prepare, 'the shell asked the replacement page to save before closing');
    const quitDeadline = h.timers.find((timer) => timer.ms === QUIT_SAVE_DEADLINE_MS && !timer.cleared);
    assert.ok(quitDeadline, 'the save handoff carries a deadline');

    // The failed page never answers. The deadline closes the window instead of trapping it.
    quitDeadline.fn();
    await settle();
    assert.equal(win.destroyed, true, 'expiry closes the dark window');
  } finally {
    h.cleanup();
  }
});
