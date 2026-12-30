import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { save } from '../src/save/saveSystem.js';
import { installSimCommandSink } from '../src/core/simLaneCommands.js';
import { createHudDragController, hudLayoutMoved, readHudLayout, resetHudLayout } from '../src/ui/hudLayout.js';
import { SAVE_JOURNAL_EVENT } from '../src/save/saveDirtyJournal.js';

test('Ctrl-drag stores a bounded, save-serializable placement and restores it on save load', () => {
  const documentRef = new FakeTarget();
  const element = new FakeElement({ left: 20, top: 500, width: 320, height: 84 });
  const state = { settings: {} };
  const bus = createBus();
  const changes = [];
  bus.on('hud:layoutChanged', (payload) => changes.push(payload));
  const drag = createHudDragController({
    state, bus, element, key: 'objective', documentRef, windowRef: { innerWidth: 800, innerHeight: 600 },
  });

  element.dispatchEvent(pointer('pointerdown', 40, 520, { ctrlKey: true, pointerId: 7 }));
  documentRef.dispatchEvent(pointer('pointermove', 500, 400, { pointerId: 7 }));
  documentRef.dispatchEvent(pointer('pointerup', 500, 400, { pointerId: 7 }));

  assert.deepEqual(readHudLayout(state, 'objective'), { x: 468, y: 380 });
  assert.deepEqual(JSON.parse(JSON.stringify(state.settings.ui.hudLayout)), {
    objective: { x: 468, y: 380 },
  }, 'placement lives in saved settings, not transient DOM state');
  assert.deepEqual(changes, [{ key: 'objective', placement: { x: 468, y: 380 } }]);
  assert.equal(element.style.position, 'fixed');
  assert.equal(element.style.left, '468px');
  assert.equal(element.style.top, '380px');

  state.settings.ui.hudLayout.objective = { x: 40, y: 36 };
  bus.emit('save:loaded', {});
  assert.equal(element.style.left, '40px');
  assert.equal(element.style.top, '36px');
  drag.destroy();
});

test('a panel placed on a wide window stays inside a smaller one, and goes back when the window grows', () => {
  const documentRef = new FakeTarget();
  const windowRef = new FakeWindow(1920, 1080);
  const element = new FakeElement({ left: 0, top: 0, width: 300, height: 80 });
  const state = { settings: { ui: { hudLayout: { objective: { x: 1600, y: 980 } } } } };
  const drag = createHudDragController({ state, bus: createBus(), element, key: 'objective', documentRef, windowRef });
  assert.deepEqual([element.style.left, element.style.top], ['1600px', '980px']);

  windowRef.resizeTo(1280, 720);
  assert.deepEqual([element.style.left, element.style.top], ['968px', '628px'], 'held inside the gutter');
  assert.deepEqual(readHudLayout(state, 'objective'), { x: 1600, y: 980 }, 'the player\'s own place is not rewritten');

  windowRef.resizeTo(1920, 1080);
  assert.deepEqual([element.style.left, element.style.top], ['1600px', '980px']);

  // The save was made on the wide window and is loaded on the small one.
  windowRef.innerWidth = 1280;
  const late = new FakeElement({ left: 0, top: 0, width: 300, height: 80 });
  createHudDragController({ state, bus: createBus(), element: late, key: 'objective', documentRef, windowRef });
  assert.equal(late.style.left, '968px');

  drag.destroy();
  windowRef.resizeTo(800, 600);
  assert.equal(element.style.left, '1600px', 'a destroyed panel no longer listens');
});

test('a panel that loads hidden is fitted once it has a size', () => {
  const windowRef = new FakeWindow(1280, 720);
  const element = new FakeElement({ left: 0, top: 0, width: 0, height: 0 });
  const state = { settings: { ui: { hudLayout: { objective: { x: 1200, y: 40 } } } } };
  createHudDragController({ state, bus: createBus(), element, key: 'objective', documentRef: new FakeTarget(), windowRef });
  element.rect = { left: 0, top: 0, width: 300, height: 80 };
  windowRef.observers.forEach((notify) => notify());
  assert.equal(element.style.left, '968px');
});

test('Ctrl-click without dragging moves nothing, saves nothing and still clicks', () => {
  const documentRef = new FakeTarget();
  const element = new FakeElement({ left: 20, top: 500, width: 320, height: 84 });
  const state = { settings: {} };
  const bus = createBus();
  const changes = [];
  bus.on('hud:layoutChanged', (payload) => changes.push(payload));
  createHudDragController({ state, bus, element, key: 'band', documentRef, windowRef: new FakeWindow(800, 600) });
  element.dispatchEvent(pointer('pointerdown', 40, 520, { ctrlKey: true, pointerId: 7 }));
  documentRef.dispatchEvent(pointer('pointermove', 42, 521, { pointerId: 7 }));
  documentRef.dispatchEvent(pointer('pointerup', 42, 521, { pointerId: 7 }));
  const click = pointer('click', 42, 521);
  element.dispatchEvent(click);
  assert.equal(readHudLayout(state, 'band'), null);
  assert.equal(element.style.position, undefined);
  assert.deepEqual(changes, []);
  assert.equal(click.stopped, false);
});

test('a panel follows the pointer inside a host that is offset and scaled, and moves into that host', () => {
  const documentRef = new FakeTarget();
  const row = new FakeElement({ left: 900, top: 24, width: 300, height: 46 });
  const host = new FakeElement({ left: 60, top: 40, width: 459, height: 300 });
  Object.assign(host, { offsetWidth: 306, offsetHeight: 200 }); // drawn at 1.5
  const element = new FakeElement({ left: 900, top: 24, width: 100, height: 46 });
  row.appendChild(element);
  const state = { settings: {} };
  createHudDragController({
    state, bus: createBus(), element, key: 'band', host, documentRef, windowRef: new FakeWindow(1920, 1080),
  });
  element.dispatchEvent(pointer('pointerdown', 910, 34, { ctrlKey: true, pointerId: 1 }));
  assert.equal(element.parentNode, row, 'a press alone leaves it where it is');
  documentRef.dispatchEvent(pointer('pointermove', 520, 350, { pointerId: 1 }));
  assert.equal(element.parentNode, host);
  // On screen its corner must be at 510,340, 10 px up and left of the pointer.
  assert.deepEqual([60 + parseFloat(element.style.left) * 1.5, 40 + parseFloat(element.style.top) * 1.5], [510, 340]);
  documentRef.dispatchEvent(pointer('pointerup', 520, 350, { pointerId: 1 }));
  assert.deepEqual(readHudLayout(state, 'band'), { x: 510, y: 340 });
});

test('a placed panel that leaves its host empty still lands under the pointer', () => {
  const place = (hostRect, own) => {
    const host = Object.assign(new FakeElement(hostRect), own);
    const element = new FakeElement({ left: 0, top: 0, width: 300, height: 80 });
    const state = { settings: { ui: { hudLayout: { objective: { x: 600, y: 800 } } } } };
    createHudDragController({
      state, bus: createBus(), element, key: 'objective', host, documentRef: new FakeTarget(), windowRef: new FakeWindow(1920, 1080),
    });
    return [element.style.left, element.style.top];
  };
  // The tracker was the column's only row, so the column drawn at 1.2 is now 0 px tall.
  assert.deepEqual(place({ left: 60, top: 40, width: 360, height: 0 }, { offsetWidth: 300, offsetHeight: 0 }),
    ['450px', '633.33px']);
  // Not enlarged: a 40.4 px tall row reports 40, which is rounding and must not count as a scale.
  assert.deepEqual(place({ left: 60, top: 40, width: 306, height: 40.4 }, { offsetWidth: 306, offsetHeight: 40 }),
    ['540px', '760px']);
});

test('with the simulation in its worker the drag still shows on the page and reaches the saved copy', async () => {
  const sent = [];
  const uninstall = installSimCommandSink((command) => sent.push(command));
  try {
    const documentRef = new FakeTarget();
    const element = new FakeElement({ left: 20, top: 500, width: 320, height: 84 });
    const state = { settings: {} };
    const bus = createBus();
    createHudDragController({ state, bus, element, key: 'objective', documentRef, windowRef: new FakeWindow(800, 600) });
    element.dispatchEvent(pointer('pointerdown', 40, 520, { ctrlKey: true, pointerId: 7 }));
    documentRef.dispatchEvent(pointer('pointermove', 300, 300, { pointerId: 7 }));
    documentRef.dispatchEvent(pointer('pointermove', 340, 320, { pointerId: 7 }));
    documentRef.dispatchEvent(pointer('pointerup', 340, 320, { pointerId: 7 }));
    assert.equal(element.style.left, '320px');
    assert.deepEqual(readHudLayout(state, 'objective'), { x: 320, y: 300 });
    assert.deepEqual(sent, [{ kind: 'settings', key: 'settings.ui.hudLayout', value: { key: 'objective', x: 320, y: 300 } }],
      'one write, when the drag ends');

    assert.equal(hudLayoutMoved(state), true);
    resetHudLayout(state, bus);
    await Promise.resolve();
    assert.equal(hudLayoutMoved(state), false);
    assert.equal(element.style.position, '', 'the panel is back in its own seat');
    assert.deepEqual(sent.at(-1), { kind: 'settings', key: 'settings.ui.hudLayout', value: null });
  } finally { uninstall?.(); }
});

// 196d6ec399 made autosave predictable: HUD placement now records a dirty journal entry
// for the next save and never triggers an autosave by itself (saveSystem.js hud handler).
test('HUD placement survives the normal settings save and records dirty instead of autosaving', () => {
  const state = {
    mode: 'flight',
    settings: {
      gameplay: { autosaveIntervalS: 120 },
      ui: { hudLayout: { band: { x: 514, y: 196 } } },
    },
  };
  const savedSettings = save._serializeSettings.call({ state });
  const restored = { settings: { gameplay: {}, controls: {} } };
  save._restoreSettings.call({
    state: restored,
    _readProfileSettings: () => null,
  }, savedSettings);
  assert.deepEqual(restored.settings.ui.hudLayout.band, { x: 514, y: 196 });

  const bus = createBus();
  const reasons = [];
  const dirty = [];
  save.init.call({
    state,
    bus,
    helpers: {},
    registry: {},
    _loadProfileSettings() {},
    _syncSharedPlayerStore() {},
    _cancelCeresAttachmentRestore() {},
    _cancelCeresEntityReferenceRestore() {},
    // init() retains the temporary-campaign snapshot before wiring (cf0b1e1b16).
    _retainTemporaryCampaignState() {},
    _publishSharedStoreStatus() {},
    recordDirty(event, detail) { dirty.push({ event, detail }); },
    requestAutosave(reason) { reasons.push(reason); },
  }, { state, bus, helpers: {}, registry: {} });
  bus.emit('hud:layoutChanged', { key: 'band', placement: { x: 514, y: 196 } });
  assert.deepEqual(reasons, [], 'a layout change never triggers an autosave by itself');
  assert.deepEqual(dirty, [{
    event: SAVE_JOURNAL_EVENT.PLAYER,
    detail: { reason: 'hud_layout', key: 'band' },
  }], 'the placement is journalled for the next save');
});

class FakeTarget {
  constructor() { this.listeners = new Map(); this.documentElement = { clientWidth: 800, clientHeight: 600 }; }
  addEventListener(name, fn) {
    const listeners = this.listeners.get(name) || new Set();
    listeners.add(fn);
    this.listeners.set(name, listeners);
  }
  removeEventListener(name, fn) { this.listeners.get(name)?.delete(fn); }
  dispatchEvent(event) { for (const listener of this.listeners.get(event.type) || []) listener(event); }
}

class FakeWindow extends FakeTarget {
  constructor(width, height) {
    super();
    this.innerWidth = width;
    this.innerHeight = height;
    const observers = this.observers = [];
    this.ResizeObserver = class { constructor(notify) { observers.push(notify); } observe() {} disconnect() {} };
  }
  resizeTo(width, height) { this.innerWidth = width; this.innerHeight = height; this.dispatchEvent({ type: 'resize' }); }
}

class FakeElement extends FakeTarget {
  constructor(rect) {
    super();
    this.rect = rect;
    this.style = {};
    this.dataset = {};
    this.attributes = new Map();
    this.classList = new FakeClassList();
  }
  getBoundingClientRect() { return this.rect; }
  appendChild(child) { child.parentNode = this; return child; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
}

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...tokens) { tokens.forEach((token) => this.values.add(token)); }
  remove(...tokens) { tokens.forEach((token) => this.values.delete(token)); }
  contains(token) { return this.values.has(token); }
}

function pointer(type, clientX, clientY, extra = {}) {
  return {
    type, button: 0, clientX, clientY, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
    ...extra,
  };
}
