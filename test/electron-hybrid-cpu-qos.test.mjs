import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const mainPath = fileURLToPath(new URL('../electron/main.cjs', import.meta.url));
const require = createRequire(mainPath);
const { PRIORITY_ABOVE_NORMAL, PRIORITY_NORMAL } = os.constants.priority;
const backgroundSwitches = [
  'disable-renderer-backgrounding',
  'disable-backgrounding-occluded-windows',
  'disable-background-timer-throttling',
];
const browserPid = 100;
const rendererPid = 101;
const gpuPid = 102;
const gamePids = [browserPid, rendererPid, gpuPid];

async function launchPlayer(t, { platform = 'win32', deniedPid } = {}) {
  const userData = mkdtempSync(join(os.tmpdir(), 'sf-priority-'));
  t.after(() => rmSync(userData, { recursive: true, force: true }));
  const switches = [];
  const calls = [];
  const warnings = [];
  const exits = [];
  let switchesBeforeReady;
  let win;
  const app = Object.assign(new EventEmitter(), {
    isPackaged: false,
    commandLine: { appendSwitch(name) { switches.push(name); } },
    getPath(name) { return join(userData, name); },
    requestSingleInstanceLock() { return true; },
    whenReady() {
      switchesBeforeReady = switches.slice();
      return Promise.resolve();
    },
    getAppMetrics() {
      return [
        { pid: browserPid, type: 'Browser' },
        { pid: rendererPid, type: 'Tab' },
        { pid: gpuPid, type: 'GPU' },
        { pid: 103, type: 'Tab' },
        { pid: 104, type: 'Utility' },
      ];
    },
    exit(code) { exits.push(code); },
  });
  class BrowserWindow extends EventEmitter {
    constructor() {
      super();
      win = this;
      this.webContents = Object.assign(new EventEmitter(), {
        session: { setPermissionCheckHandler() {}, setPermissionRequestHandler() {} },
        setWindowOpenHandler() {},
        isDestroyed: () => false,
        getOSProcessId: () => rendererPid,
        getURL: () => this.url,
        send() {},
      });
    }
    isDestroyed() { return false; }
    isMinimized() { return false; }
    isFullScreen() { return false; }
    isVisible() { return this.visible === true; }
    isFocused() { return this.focused === true; }
    removeMenu() {}
    show() { this.visible = true; this.focus(); }
    focus() { this.focused = true; this.emit('focus'); }
    blur() { this.focused = false; this.emit('blur'); }
    async loadURL(url) {
      this.url = url;
      this.webContents.emit('did-finish-load');
      this.emit('ready-to-show');
    }
  }
  const server = Object.assign(new EventEmitter(), {
    listen(port, _host, ready) { this.port = port; ready(); },
    address() { return { port: this.port }; },
  });
  const electron = {
    app, BrowserWindow,
    ipcMain: Object.assign(new EventEmitter(), { handle() {} }),
    powerMonitor: new EventEmitter(),
  };
  const mockedModules = new Map([
    ['electron', electron],
    ['node:module', {}],
    ['node:os', {
      constants: os.constants,
      setPriority(pid, priority) {
        calls.push([pid, priority]);
        if (pid === deniedPid) throw new Error('access denied');
      },
    }],
    ['../scripts/lib/gameServer.cjs', { createGameServer: () => server }],
    ['../scripts/lib/playerPresence.cjs', { startPlayerPresence: () => () => {} }],
  ]);
  runInNewContext(readFileSync(mainPath, 'utf8'), {
    __dirname: dirname(mainPath),
    module: { exports: {} },
    process: { platform, env: { SPACEFACE_DEV_SIM_WORKER_BUNDLE: '0', SPACEFACE_BUILD_HASH: 'test' } },
    require: (id) => mockedModules.get(id) ?? require(id),
    URL, setTimeout, clearTimeout,
    console: { ...console, warn: (...args) => warnings.push(args.join(' ')) },
  }, { filename: mainPath });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(exits, []);
  assert.equal(win?.isFocused(), true, 'the player window opens and takes focus');
  return { win, calls, switchesBeforeReady, warnings };
}

test('the normal Windows launch applies Chromium switches early and raises only the game processes while focused', async (t) => {
  const { win, calls, switchesBeforeReady } = await launchPlayer(t);
  assert.deepEqual(switchesBeforeReady.filter((name) => backgroundSwitches.includes(name)), backgroundSwitches);
  assert.deepEqual(calls.splice(0), gamePids.map((pid) => [pid, PRIORITY_ABOVE_NORMAL]));

  win.blur();
  assert.deepEqual(calls, gamePids.map((pid) => [pid, PRIORITY_NORMAL]));
});

test('a failed Windows priority call logs once and still updates the other processes', async (t) => {
  const { win, calls, warnings } = await launchPlayer(t, { deniedPid: rendererPid });
  win.blur();
  assert.deepEqual(calls, [
    ...gamePids.map((pid) => [pid, PRIORITY_ABOVE_NORMAL]),
    ...gamePids.map((pid) => [pid, PRIORITY_NORMAL]),
  ]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /priority.*access denied/);
});

test('a non-Windows player launch adds no Chromium background switches or priority calls', async (t) => {
  const { win, calls, switchesBeforeReady } = await launchPlayer(t, { platform: 'darwin' });
  win.blur();
  assert.deepEqual(switchesBeforeReady.filter((name) => backgroundSwitches.includes(name)), []);
  assert.deepEqual(calls, []);
});
