'use strict';

// Precision Touchpad is an optional desktop input source. Only an opted-in
// foreground game document may own it. No thread-wide registration or hook.
const CAPTURE = 'spaceface:trackpad-capture';
const FRAME = 'spaceface:trackpad-frame';
const UPDATE = 0x245, DOWN = 0x246, UP = 0x247, CAPTURE_CHANGED = 0x24c;
const POINTER_MESSAGES = [UPDATE, DOWN, UP, CAPTURE_CHANGED];
const PT_TOUCHPAD = 5, IN_CONTACT = 0x4, CANCELLED = 0x8000, LIFTED = 0x40000;

// POINTER_TOUCH_INFO starts with POINTER_INFO. Its two handles are the
// only variable-width fields. HIMETRIC units are 0.01 mm on the device.
function readContacts(buffer, count, word) {
  if (count !== 2) return null;
  const stride = word === 8 ? 144 : 136;
  const position = 24 + 2 * word;
  const frame = buffer.readUInt32LE(8);
  const points = [];
  for (const base of [0, stride]) {
    const flags = buffer.readUInt32LE(base + 12);
    if (buffer.readUInt32LE(base) !== PT_TOUCHPAD || buffer.readUInt32LE(base + 8) !== frame
        || !(flags & IN_CONTACT) || (flags & (CANCELLED | LIFTED))) return null;
    points.push({ id: buffer.readUInt32LE(base + 4),
      x: buffer.readInt32LE(base + position) / 100, y: buffer.readInt32LE(base + position + 4) / 100 });
  }
  if (points[0].id === points[1].id) return null;
  if (points[0].id > points[1].id) points.reverse();
  return { frame, points };
}

let windows;
function nativeApi() {
  if (windows) return windows;
  const koffi = require('koffi');
  const user = koffi.load('user32.dll');
  const register = user.func('int __stdcall RegisterTouchpadCapableWindow(uintptr_t, int)');
  const getType = user.func('int __stdcall GetPointerType(uint32_t, void *)');
  const getFrame = user.func('int __stdcall GetPointerFrameTouchpadInfo(uint32_t, void *, void *)');
  const find = user.func('uintptr_t __stdcall FindWindowExW(uintptr_t, uintptr_t, const char16_t *, const char16_t *)');
  const visible = user.func('int __stdcall IsWindowVisible(uintptr_t)');
  const threadOf = user.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t, void *)');
  const thread = koffi.load('kernel32.dll').func('uint32_t __stdcall GetCurrentThreadId()');
  const controls = koffi.load('comctl32.dll');
  const watch = controls.func('int __stdcall SetWindowSubclass(uintptr_t, void *, uintptr_t, uintptr_t)');
  const remove = controls.func('int __stdcall RemoveWindowSubclass(uintptr_t, void *, uintptr_t)');
  const forward = controls.func('intptr_t __stdcall DefSubclassProc(uintptr_t, uint32_t, uintptr_t, intptr_t)');
  const word = koffi.sizeof('uintptr_t');
  const count = Buffer.alloc(4), buffer = Buffer.alloc(3 * 144);

  // Chromium's LegacyRenderWidgetHostHWND forwards WM_POINTER directly to its
  // event target, bypassing the top-level Electron hook. Observe that one child
  // on our UI thread and always chain to Chromium. Keep the trampoline live for
  // the DLL's lifetime, including a native destruction during a nested callback.
  const children = new Map();
  const proc = koffi.proto('__stdcall', 'intptr_t',
    ['uintptr_t', 'uint32_t', 'uintptr_t', 'intptr_t', 'uintptr_t', 'uintptr_t']);
  const callback = koffi.register((hwnd, message, w, l) => {
    const listener = children.get(hwnd);
    if (listener && POINTER_MESSAGES.includes(message)) listener(message, Number(w) & 0xffff);
    if (message === 0x82 && listener) { // WM_NCDESTROY
      children.delete(hwnd);
      remove(hwnd, callback, 1);
      listener(CAPTURE_CHANGED);
    }
    return forward(hwnd, message, w, l);
  }, koffi.pointer(proc));

  windows = {
    register,
    read(id) {
      if (!getType(id, count) || count.readUInt32LE() !== PT_TOUCHPAD) return undefined;
      // A third contact must invalidate the pair, even when the API truncates.
      count.writeUInt32LE(3);
      return getFrame(id, count, buffer) ? readContacts(buffer, count.readUInt32LE(), word) : null;
    },
    watchContent(root, listener) {
      let hwnd = 0;
      do {
        hwnd = find(root, hwnd, 'Chrome_RenderWidgetHostHWND', null);
      } while (hwnd && !visible(hwnd));
      if (!hwnd) return null;
      if (threadOf(hwnd, null) !== thread() || children.has(hwnd) || !watch(hwnd, callback, 1, 0)) {
        throw new Error('trackpad content window unavailable');
      }
      children.set(hwnd, listener);
      const stop = () => {
        if (children.get(hwnd) !== listener) return;
        children.delete(hwnd);
        register(hwnd, 0);
        remove(hwnd, callback, 1);
      };
      if (!register(hwnd, 1)) { stop(); throw new Error('trackpad registration refused'); }
      return stop;
    },
  };
  return windows;
}

function capture(win, api, send) {
  const handle = win.getNativeWindowHandle();
  const root = handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE();
  const hooks = [];
  let pair = null, stopped = false, registered = false, stopContent;
  function reset() {
    if (pair) { pair = null; send([]); }
  }
  function pointer(message, id) {
    if (stopped) return;
    try {
      const ours = pair?.points.some(point => point.id === id);
      if (message === CAPTURE_CHANGED || message === UP) {
        if (ours || id === undefined) reset();
        return;
      }
      const next = api.read(id);
      if (next === undefined && !ours) return; // Mouse, pen or touchscreen.
      if (!next) { reset(); return; }
      if (pair && pair.points.some((point, i) => point.id !== next.points[i].id)) reset();
      if (pair?.frame === next.frame) return; // One WM_POINTER per contact.
      pair = next;
      send(pair.points);
    } catch { reset(); }
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    stopContent?.();
    if (!win.isDestroyed()) {
      if (registered) api.register(root, 0);
      for (const message of hooks) win.unhookWindowMessage(message);
    }
    reset();
  }
  try {
    for (const message of POINTER_MESSAGES) {
      if (win.isWindowMessageHooked(message)) throw new Error('existing pointer owner');
      win.hookWindowMessage(message, w => pointer(message, w.readUInt16LE()));
      hooks.push(message);
    }
    registered = !!api.register(root, 1);
    if (!registered) throw new Error('trackpad registration refused');
    stopContent = api.watchContent(root, pointer);
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}

function installChaseTrackpad(win, ipcMain, gameUrl, load = nativeApi) {
  const page = win.webContents;
  let owner, lease, stop, navigating = false;
  const owns = frame => !navigating && frame && !page.isDestroyed()
    && frame === page.mainFrame && frame.url === gameUrl;
  const send = points => {
    try { if (owns(owner)) owner.send(FRAME, lease, points); } catch { /* retired frame */ }
  };
  function suspend() {
    stop?.();
    stop = null;
  }
  function resume() {
    if (stop || !owns(owner) || win.isDestroyed() || !win.isFocused() || !win.isVisible() || win.isMinimized()) return;
    // A missing optional DLL or an older Windows build leaves wheel input
    // available. Tell the subscribing document to use its scroll fallback.
    try { stop = capture(win, load(), send); } catch { send(null); }
  }
  function retire() {
    suspend();
    owner = null;
  }
  function request(event, id, enabled) {
    if (event.sender !== page || !owns(event.senderFrame) || !Number.isSafeInteger(id) || id < 1) return;
    if (enabled === false && id === lease) retire();
    if (enabled !== true) return;
    if (id !== lease) retire();
    owner = event.senderFrame;
    lease = id;
    resume();
  }
  function dispose() {
    retire();
    ipcMain.removeListener(CAPTURE, request);
  }
  ipcMain.on(CAPTURE, request);
  for (const event of ['blur', 'hide', 'minimize']) win.on(event, suspend);
  for (const event of ['focus', 'show', 'restore']) win.on(event, resume);
  page.on('did-start-navigation', event => {
    if (!event.isMainFrame) return;
    retire();
    navigating = !event.isSameDocument;
  });
  page.on('did-navigate', () => { navigating = false; });
  page.on('render-process-gone', retire);
  page.once('destroyed', dispose);
  win.once('closed', dispose);
}

module.exports = { installChaseTrackpad, readContacts, nativeApi };
