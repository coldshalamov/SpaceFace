import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { installChaseTrackpad, readContacts } from '../electron/chaseTrackpad.cjs';

const CONTROL = 'spaceface:trackpad-capture', FRAME = 'spaceface:trackpad-frame';
const URL_GAME = 'http://127.0.0.1:4950/';
const pair = [{ id: 5, x: -3.45, y: 67.89 }, { id: 11, x: 65.43, y: 2.1 }];

test('native PTP coordinates use the device, preserve IDs and reject partial contact frames', () => {
  for (const [word, stride, offset] of [[8, 144, 40], [4, 136, 32]]) {
    const data = Buffer.alloc(3 * stride);
    for (const [i, p] of [...pair].reverse().entries()) {
      const base = i * stride;
      data.writeUInt32LE(5, base);
      data.writeUInt32LE(p.id, base + 4);
      data.writeUInt32LE(37, base + 8);
      data.writeUInt32LE(0x24004, base + 12);
      data.writeInt32LE(Math.round(100 * p.x), base + offset);
      data.writeInt32LE(Math.round(100 * p.y), base + offset + 4);
    }
    assert.deepEqual(readContacts(data, 2, word), { frame: 37, points: pair });
    for (const count of [0, 1, 3]) assert.equal(readContacts(data, count, word), null);
    for (const [slot, value] of [[0, 2], [4, 5], [8, 36], [12, 0], [12, 0x8004], [12, 0x40004]]) {
      const changed = Buffer.from(data);
      changed.writeUInt32LE(value, slot);
      assert.equal(readContacts(changed, 2, word), null);
    }
  }
});

function setup() {
  const ipc = new EventEmitter(), win = new EventEmitter(), page = new EventEmitter();
  const hooks = new Map(), frames = [], calls = [];
  const mainFrame = { url: URL_GAME, send(channel, lease, contacts) {
    assert.equal(channel, FRAME);
    frames.push({ lease, contacts });
  } };
  Object.assign(page, { mainFrame, isDestroyed: () => false });
  Object.assign(win, {
    webContents: page, isVisible: () => true, isFocused: () => true,
    isMinimized: () => false, isDestroyed: () => false,
    getNativeWindowHandle: () => Buffer.from([4, 0, 0, 0, 1, 0, 0, 0]),
    hookWindowMessage: (id, cb) => hooks.set(id, cb),
    unhookWindowMessage: id => hooks.delete(id),
    isWindowMessageHooked: id => hooks.has(id),
  });
  const device = {
    register(hwnd, enable) { assert.equal(hwnd, 0x100000004n); calls.push(enable); return true; },
    watchContent(hwnd, listener) {
      device.child = listener;
      return () => { device.child = null; };
    },
    read: id => id === 99 ? undefined : device.next,
    next: { frame: 1, points: pair },
  };
  const owner = { sender: page, senderFrame: mainFrame };
  installChaseTrackpad(win, ipc, URL_GAME, () => device);
  const subscribe = (id = 1, enabled = true, event = owner) => ipc.emit(CONTROL, event, id, enabled);
  const pointer = (msg, id) => hooks.get(msg)(Buffer.from([id, 0, 0xff, 0xff]));
  return { win, page, ipc, hooks, frames, calls, device, owner, subscribe, pointer };
}

test('only a trusted subscribed main frame can capture, and lifecycle exits clear a held pair', () => {
  const { win, page, ipc, hooks, frames, calls, device, owner, subscribe, pointer } = setup();
  subscribe(1, true, { ...owner, senderFrame: { ...page.mainFrame } });
  subscribe(1, true, { ...owner, sender: {} });
  page.mainFrame.url = URL_GAME + 'elsewhere';
  subscribe();
  page.mainFrame.url = URL_GAME;
  win.emit('focus');
  assert.deepEqual(calls, []);
  subscribe();
  subscribe();
  assert.deepEqual(calls, [1]);
  pointer(0x246, 5);
  device.child(0x245, 11);
  pointer(0x245, 99);
  assert.deepEqual(frames, [{ lease: 1, contacts: pair }], 'one contact packet per frame');
  const retired = device.child;
  win.emit('blur');
  assert.equal(hooks.size, 0);
  assert.equal(device.child, null);
  retired(0x245, 5);
  assert.deepEqual(frames.map(x => x.contacts), [pair, []]);
  win.emit('focus');
  device.child(0x246, 5);
  pointer(0x24c, 5);
  assert.deepEqual(frames.slice(-2).map(x => x.contacts), [pair, []]);
  pointer(0x246, 5);
  pointer(0x247, 11);
  assert.deepEqual(frames.slice(-2).map(x => x.contacts), [pair, []]);
  device.next = { frame: 2, points: pair };
  pointer(0x245, 5);
  device.next = null;
  pointer(0x245, 5);
  assert.deepEqual(frames.slice(-2).map(x => x.contacts), [pair, []]);
  page.emit('did-start-navigation', { isMainFrame: false });
  assert.equal(hooks.size, 4);
  page.emit('did-start-navigation', { isMainFrame: true });
  subscribe();
  assert.equal(hooks.size, 0);
  page.emit('did-navigate');
  win.emit('focus');
  assert.equal(hooks.size, 0);
  subscribe(2);
  subscribe(1, false);
  assert.equal(hooks.size, 4);
  subscribe(2, false);
  assert.equal(hooks.size, 0);
  subscribe(3);
  win.emit('closed');
  assert.equal(hooks.size, 0);
  assert.equal(ipc.listenerCount(CONTROL), 0);
  assert.deepEqual(calls, [1, 0, 1, 0, 1, 0, 1, 0]);
});

test('refused registration or child attachment leaves ordinary Electron hooks untouched', () => {
  const { hooks, device, subscribe, calls, frames } = setup();
  const other = () => {};
  hooks.set(0x247, other);
  subscribe();
  assert.deepEqual([...hooks], [[0x247, other]]);
  hooks.clear();
  device.watchContent = () => { throw new Error('unsupported child'); };
  subscribe(2);
  assert.deepEqual(calls, [1, 0]);
  device.register = () => false;
  subscribe(3);
  assert.equal(hooks.size, 0);
  assert.deepEqual(frames, [1, 2, 3].map(lease => ({ lease, contacts: null })));
});

test('the Windows preload exposes only a leased subscription and strips native details', () => {
  const ipcRenderer = new EventEmitter(), exposed = new Map(), sent = [];
  ipcRenderer.send = (...args) => sent.push(args);
  const contextBridge = { exposeInMainWorld: (name, value) => exposed.set(name, value) };
  vm.runInNewContext(readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8'), {
    process: { platform: 'win32', isMainFrame: true, env: {} },
    require: name => { assert.equal(name, 'electron'); return { ipcRenderer, contextBridge }; },
  });
  const bridge = exposed.get('spacefaceTrackpad');
  assert.deepEqual(Object.keys(bridge), ['subscribe']);
  assert.deepEqual(sent, []);
  const frames = [];
  const a = bridge.subscribe(points => frames.push(structuredClone(points)));
  const b = bridge.subscribe(() => {});
  ipcRenderer.emit(FRAME, { secret: true }, 1, pair.map(p => ({ ...p, hwnd: 1 })));
  a(); a(); b();
  const next = bridge.subscribe(points => frames.push(structuredClone(points)));
  ipcRenderer.emit(FRAME, {}, 1, pair);
  ipcRenderer.emit(FRAME, {}, 2, [pair[0]]);
  ipcRenderer.emit(FRAME, {}, 2, []);
  ipcRenderer.emit(FRAME, {}, 2, null);
  next();
  assert.deepEqual(frames, [pair, [], null]);
  assert.deepEqual(sent, [[CONTROL, 1, true], [CONTROL, 1, false], [CONTROL, 2, true], [CONTROL, 2, false]]);
  assert.equal(ipcRenderer.listenerCount(FRAME), 0);
});
