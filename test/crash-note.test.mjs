import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { renderCrashNote } from '../electron/releaseIdentity.cjs';
import { createSessionLog, MAX_BYTES } from '../electron/sessionLog.cjs';

const entry = fileURLToPath(new URL('../electron/main.cjs', import.meta.url));
const realRequire = createRequire(entry);
function start(root, dialog) {
  const paths = {};
  const handlers = new Map();
  const app = Object.assign(new EventEmitter(), {
    commandLine: { appendSwitch() {} },
    getPath(name) { return paths[name] || path.join(root, name); },
    setPath(name, dir) { paths[name] = dir; },
    getVersion: () => '1.0',
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}),
    disableHardwareAcceleration() {},
  });
  const ipcMain = Object.assign(new EventEmitter(), {
    handle(name, fn) { handlers.set(name, fn); },
  });
  const sandbox = {
    module: { exports: {} }, __dirname: path.dirname(entry), URL, setTimeout, clearTimeout, console,
    process: Object.assign(new EventEmitter(), {
      platform: 'win32', env: { SPACEFACE_BUILD_HASH: 'ffffabcd' }, versions: {}, uptime: () => 125,
      execPath: path.join(root, 'game.exe'), resourcesPath: root,
    }),
    require(name) {
      if (name === 'electron') return { app, ipcMain, dialog, crashReporter: { start() {} } };
      if (name === 'node:module') return {};
      if (name === '../scripts/lib/gameServer.cjs') return {};
      return realRequire(name);
    },
  };
  vm.runInNewContext(fs.readFileSync(entry, 'utf8'), sandbox, { filename: entry });
  return {
    pending: () => handlers.get('spaceface:crash-note-status')().pending,
    act: async (action) => ({ ...await handlers.get('spaceface:crash-note')({}, { action }) }),
    stop: (stop, frame) => {
      const mainFrame = {};
      ipcMain.emit('spaceface:simulation-stop', { sender: { mainFrame }, senderFrame: frame || mainFrame }, stop);
    },
    latest: () => JSON.parse(fs.readFileSync(path.join(app.getPath('crashDumps'), 'reports', 'latest.json'), 'utf8')),
    write: (event) => sandbox.module.exports.writeCrashReport({
      reportDir: app.getPath('crashDumps'), identity: { version: '1.0', build: 'abcd' }, event,
    }),
  };
}

test('only the selected facts and eight stack lines leave the shell', () => {
  const text = renderCrashNote({
    get runtime() { throw Error('private'); }, get pid() { throw Error('private'); },
    event: { message: 'x'.repeat(500), stack: Array.from({length: 10}, (_, i) => 'frame' + i).join('\n') },
  });
  assert.equal(text.split('\n')[1], 'Message: ' + 'x'.repeat(300));
  assert.match(text, /frame7/);
  assert.doesNotMatch(text, /frame8|Version|Kind|When|Ran for/);
});

test('save, cancel and dismiss operate on real reports across starts', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'Made Up Pilot-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const filePath = path.join(root, 'report.txt');
  let canceled = true;
  const dialog = { showSaveDialog(_parent, options) {
    assert.equal(options.title, 'Save report');
    assert.equal(options.defaultPath, path.join(root, 'documents', 'spaceface-report.txt'));
    return { canceled, filePath };
  } };
  const h = start(root, dialog);
  assert.equal(h.pending(), false);
  h.write({ processType: 'main', reason: 'exception', message: 'Lost ' + path.join(root, 'game.js'),
    stack: 'at fly (C:\\Users\\Made Up Pilot\\flight.js:17)\nat /home/Made Up Pilot/ship.js:4' });
  assert.equal(h.pending(), true);
  assert.deepEqual(await h.act('save'), { ok: false, canceled: true });
  assert.equal(fs.existsSync(filePath), false);
  assert.equal(h.pending(), true);
  canceled = false;
  assert.deepEqual(await h.act('save'), { ok: true, canceled: false });
  const text = fs.readFileSync(filePath, 'utf8');
  assert.match(text, /Version: 1.0 abcd\nKind: main exception\nRan for: 2m 5s/);
  assert.match(text, /game\.js[\s\S]*flight\.js:17[\s\S]*ship\.js:4/);
  assert.doesNotMatch(text, /[\\/]|Made Up Pilot|undefined|C:/);
  assert.equal(h.pending(), false);
  await new Promise(resolve => setTimeout(resolve, 10));
  const event = { processType: 'renderer', reason: 'gone' };
  h.write(event);
  assert.equal(h.pending(), true);
  assert.deepEqual(await h.act('dismiss'), { ok: true, canceled: false });
  const next = start(root, dialog);
  assert.equal(next.pending(), false);
  await new Promise(resolve => setTimeout(resolve, 10));
  next.write(event);
  assert.equal(next.pending(), true);
  assert.deepEqual(await next.act('save'), { ok: true, canceled: false });
  const renderer = fs.readFileSync(filePath, 'utf8');
  assert.match(renderer, /Kind: renderer gone/);
  assert.doesNotMatch(renderer, /[\\/]|Made Up Pilot|undefined|Message|Where/);
});

test('a simulation the page recovered from still leaves a report that names the fault', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-stop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const h = start(root, {});
  const stop = { reason: 'lane-failure', message: 'hull is undefined', stack: 'at stepHull (hull.js:88:4) | at run (x.js:1:1)',
    mode: 'flight', sector: 'ceres', tick: 4200, seed: 987654 };
  h.stop(stop, {});
  assert.equal(h.pending(), false, 'only the game page may write one');
  h.stop(stop);
  assert.equal(h.pending(), true);
  const report = h.latest();
  assert.deepEqual(report.event, { processType: 'sim-worker', reason: 'lane-failure', message: 'hull is undefined',
    stack: 'at stepHull (hull.js:88:4)\nat run (x.js:1:1)', mode: 'flight', sector: 'ceres', tick: 4200 });
  assert.match(renderCrashNote(report), /Kind: sim-worker lane-failure[\s\S]*Message: hull is undefined\nWhere:\nat stepHull/);
});

test('the session log keeps faults without home paths, thins repeats and rotates', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-log-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'logs', 'session.log');
  let clock = Date.parse('2026-12-30T10:00:00Z');
  const log = createSessionLog({ file: () => file, now: () => new Date(clock) });
  log.write('update-check-failed', { message: 'ENOENT C:\\Users\\Jane Doe\\AppData\\app-update.yml', nested: { userDataPath: '/home/jane' } });
  for (let i = 0; i < 150; i++) log.write('page-error', { message: 'hull is undefined' });
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /update-check-failed.*app-update\.yml/);
  assert.doesNotMatch(text, /Jane|jane|Users/);
  assert.deepEqual(log.tail(clock).map(row => row.times), [undefined, undefined, 10, 100]);

  clock += 60_000;
  for (let i = 0; i < 900; i++) log.write('page-error', { message: i + 'x'.repeat(990) });
  assert.ok(fs.statSync(file).size <= MAX_BYTES);
  assert.ok(fs.statSync(file + '.1').size <= MAX_BYTES);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ['session.log', 'session.log.1']);
  assert.match(log.tail(clock, 1)[0].message, /^899x/);
});

test('a log that cannot be written never reaches the caller', () => {
  const log = createSessionLog({ file: () => { throw new Error('no user data'); } });
  log.write('page-error', { message: 'x' });
  assert.deepEqual(log.tail(Infinity), []);
});

test('the saved report carries the shell log up to the crash', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'Made Up Pilot-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const filePath = path.join(root, 'report.txt');
  const h = start(root, { showSaveDialog: () => ({ canceled: false, filePath }) });
  h.write({ processType: 'main', reason: 'exception', message: 'lost' });
  assert.deepEqual(await h.act('save'), { ok: true, canceled: false });
  const text = fs.readFileSync(filePath, 'utf8');
  assert.match(text, /Before it stopped:\n\d\d:\d\d:\d\d starting port=41788 .*version=1\.0 build=ffffabcd/);
  assert.doesNotMatch(text, /Made Up Pilot|undefined/);
});
