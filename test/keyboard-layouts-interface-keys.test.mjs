// The same physical key does the same thing on every keyboard, whatever letter is printed on it.
// Drives the real interface router, chart, wing wheel and flight input host together.
import test from 'node:test';
import assert from 'node:assert/strict';

import { installDom } from './helpers/mini-dom.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { input } from '../src/systems/input.js';
import { PILOT_BINDINGS, readKeyboardLayout } from '../src/data/inputBindingLabels.js';
import { contextHelpRows } from '../src/data/inputContexts.js';
import { BINDINGS, promptLabel } from '../src/ui/bindings.js';
import { createUiInput } from '../src/ui/input.js';
import { createWingmanRadial } from '../src/ui/wingmanRadial.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { CONTROL_SHORTCUTS, INTERFACE_KEY_OWNERS } from '../src/ui/screens/settings.js';
import { controlSections } from '../src/ui/screens/help.js';
import { crucibleDraftScreen } from '../src/ui/screens/crucibleDraft.js';
import { createFlightCluster } from '../src/ui/orrery/flightCluster.js';

// What each keyboard prints on the letter block, in physical order.
const SEATS = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight',
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon',
  'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'];
const printed = (rows, digits = '1234567890') => new Map([
  ...[...rows].map((char, i) => [SEATS[i], char]),
  ...[...digits].map((char, i) => [`Digit${(i + 1) % 10}`, char]),
]);
const LAYOUTS = {
  US: printed('qwertyuiop[]asdfghjkl;zxcvbnm,./'),
  AZERTY: printed('azertyuiop^$qsdfghjklmwxcvbn,;:!', '&é"\'(-è_çà'),
  QWERTZ: printed('qwertzuiopü+asdfghjklöyxcvbnm,.-'),
  Dvorak: printed("',.pyfgcrl/=aoeuidhtns;qjkxbmwvz"),
  Russian: printed('йцукенгшщзхъфывапролджячсмитьбю.'),
};

function keyEvent(layout, code, extra = {}) {
  return {
    code, key: LAYOUTS[layout].get(code) || (code === 'Space' ? ' ' : code), target: globalThis.document.body, repeat: false,
    shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, defaultPrevented: false, cancelBubble: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.cancelBubble = true; },
    stopImmediatePropagation() { this.cancelBubble = true; },
    ...extra,
  };
}

function setup(t) {
  const dom = installDom();
  const doc = dom.document, oldWindow = globalThis.window;
  const listen = (target) => {
    const rows = [];
    target.addEventListener = (type, fn, options) => rows.push({ type, fn, capture: options === true || options?.capture === true });
    target.removeEventListener = (type, fn) => { const i = rows.findIndex((row) => row.type === type && row.fn === fn); if (i >= 0) rows.splice(i, 1); };
    return rows;
  };
  const docRows = listen(doc);
  const win = globalThis.window = { document: doc, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, requestAnimationFrame: () => 1 };
  const winRows = listen(win);
  doc.defaultView = win;
  doc.activeElement = doc.body;
  for (const id of ['ui-root', 'hud']) {
    const el = doc.createElement('div');
    el.id = id;
    doc.body.appendChild(el);
  }
  const state = createGameState(823);
  state.mode = 'flight';
  state.playerId = 1;
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {}, team: 0 });
  const bus = createBus();
  const done = [];
  const emit = bus.emit.bind(bus);
  bus.emit = (name, payload) => {
    if (/^(ui|hud|game|band|race|voice|camera|swarm):|^toast$/.test(name)) done.push(name);
    return emit(name, payload);
  };
  const open = [];
  const manager = {
    isOpen: () => open.length > 0, top: () => open.at(-1) || null,
    getActiveScreenDef: () => (open.at(-1) === 'galaxyMap' ? chartScreen : open.at(-1) ? { id: open.at(-1) } : null),
    pushScreen(id) { done.push(`open ${id}`); open.push(id); return true; },
    popScreen() { done.push(`close ${open.pop()}`); },
  };
  const ctx = { state, bus, screenManager: manager, registry: { get: () => null } };
  const host = Object.create(input);
  host.init({ state, bus, helpers: { raycastToPlane: () => ({ x: 0, z: 0 }) } });
  const router = createUiInput(ctx, manager);
  t.after(() => {
    router.dispose();
    host.destroy();
    globalThis.window = oldWindow;
    dom.restore();
  });
  const fire = (rows, capture, event) => {
    for (const row of [...rows]) if (row.type === 'keydown' && row.capture === capture && !event.cancelBubble) row.fn(event);
  };
  const press = (layout, code, extra) => {
    const event = keyEvent(layout, code, extra);
    done.length = 0;
    fire(docRows, true, event); fire(docRows, false, event); fire(winRows, false, event);
    const flight = !!host._keys[code];
    for (const row of [...winRows]) if (row.type === 'keyup') row.fn(keyEvent(layout, code));
    return { did: [...done], flight };
  };
  return { ctx, state, bus, open, press };
}

const EXPECTED = {
  KeyP: 'open pause', KeyH: 'open help', KeyM: 'open galaxyMap', KeyN: 'open galaxyMap', KeyT: 'open pilotTree',
  KeyJ: 'open missionLog', KeyK: 'open codex', KeyI: 'ui:toggleCargo', KeyL: 'ui:toggleComms',
  KeyO: 'ui:toggleOverview', KeyZ: 'ui:wingmanRadial', Semicolon: 'hud:recallObjective', Slash: 'ui:globalFind',
};

for (const layout of Object.keys(LAYOUTS)) {
  test(`${layout}: every interface key does its one job and every flight key reaches the ship first press`, (t) => {
    const f = setup(t);
    for (const [code, action] of Object.entries(EXPECTED)) {
      const { did } = f.press(layout, code);
      f.open.length = 0;
      assert.ok(did.includes(action), `${code} printed "${LAYOUTS[layout].get(code)}" should ${action}, did ${did}`);
      assert.equal(did.filter((name) => name !== 'toast').length, 1, `${code} does one thing, did ${did}`);
    }
    assert.deepEqual(f.press(layout, 'KeyO', { shiftKey: true }).did, ['band:cycle']);
    for (const code of new Set(Object.values(PILOT_BINDINGS).flat())) {
      const { did, flight } = f.press(layout, code);
      assert.deepEqual(did, [], `${code} printed "${LAYOUTS[layout].get(code)}" stays a flight key`);
      assert.equal(flight, true, `${code} reaches the ship`);
    }
  });

  test(`${layout}: a docked pilot reads the Codex without leaving the station`, (t) => {
    const f = setup(t);
    f.open.push('station');
    assert.ok(f.press(layout, 'KeyK').did.includes('open codex'));
    assert.deepEqual(f.open, ['station', 'codex'], 'the station is still open underneath');
    f.press(layout, 'KeyK');
    assert.deepEqual(f.open, ['station'], 'the same key goes back to the station');
  });

  test(`${layout}: the key that opens the chart closes it, and the wing wheel takes its orders`, (t) => {
    const f = setup(t);
    for (const code of ['KeyM', 'KeyN']) {
      f.press(layout, code);
      assert.deepEqual(f.open, ['galaxyMap'], `${code} opens the chart`);
      let closed = 0;
      const screenManager = { popScreen() { closed++; }, top: () => 'galaxyMap' };
      assert.equal(chartScreen.onKey(keyEvent(layout, code), { ...f.ctx, screenManager }), true);
      assert.equal(closed, 1, `${code} closes the chart`);
      f.open.length = 0;
    }
    f.state.automation = { fleet: [{ id: 'wing-a', name: 'Wing A' }] };
    const orders = [];
    f.bus.on('ui:wingOrder', ({ order }) => orders.push(order));
    const wheel = createWingmanRadial({ state: f.state, bus: f.bus });
    t.after(() => wheel.close());
    f.press(layout, 'KeyZ');
    assert.equal(wheel.isOpen, true);
    f.press(layout, 'Digit7');
    assert.deepEqual(orders, ['screen']);
  });
}

test('AZERTY: the number row picks a rearm card, and an arrow never does', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const picks = [];
  const bus = { on: () => () => {}, emit: (name, payload) => { if (name === 'run:draftPickRequested') picks.push(payload.offerId); } };
  const offers = ['a', 'b', 'c'].map((id) => ({ id, name: id, verb: 'Take' }));
  const owner = { currentOffers: () => offers, rerollState: () => ({ open: false }), lastNotice: () => null };
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  crucibleDraftScreen.mount(root, { state: createGameState(1), bus, registry: { get: () => owner } });
  t.after(() => crucibleDraftScreen.dispose());
  const press = (event) => { for (const fn of [].concat(root._listeners?.get?.('keydown') || root.listeners?.keydown || [])) fn(event); };
  press(keyEvent('AZERTY', 'Numpad2', { key: 'ArrowDown' }));
  assert.deepEqual(picks, [], 'with Num Lock off the pad 2 is an arrow, not a pick');
  press(keyEvent('AZERTY', 'Digit2'));
  assert.deepEqual(picks, ['b']);
});

test('the power row lights for its key on any keyboard, and while Shift boosts', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const rows = {};
  globalThis.addEventListener = (type, fn) => { rows[type] = fn; };
  globalThis.removeEventListener = () => {};
  const slot = { id: '1', name: 'Pull', key: '1', icon: 'pull', power: 'pull' };
  const cluster = createFlightCluster({ groups: [{ ...slot, slots: [slot] }], restSlot: '1', layout: 'visor' });
  t.after(() => {
    cluster.dispose();
    delete globalThis.addEventListener;
    delete globalThis.removeEventListener;
  });
  cluster.update({
    hull: 80, hullMax: 100, shield: 40, shieldMax: 100, armor: 30, armorMax: 100, energy: 60, energyMax: 100,
    line: { classIndex: 2, tonnageLoggedT: 3000 }, boost: 0.3, drift: 5,
    ordnance: { 1: { state: 'ready', key: '1', label: 'Pull' } },
  }, null, 1 / 60, true, true);
  const key = cluster.el.querySelector('.orr-cluster__key');
  for (const event of [keyEvent('AZERTY', 'Digit1'), keyEvent('US', 'Digit1', { key: '!', shiftKey: true })]) {
    rows.keydown({ ...event, type: 'keydown' });
    assert.equal(key.classList.contains('is-pressed'), true, `lit by "${event.key}"`);
    rows.keyup({ ...event, type: 'keyup' });
    assert.equal(key.classList.contains('is-pressed'), false);
  }
});

test('prompts, Help and Settings name what the player sees on the key', async (t) => {
  t.after(() => readKeyboardLayout(null));
  assert.equal(promptLabel('starmap', 'kbm'), '[ N ]');
  assert.equal(BINDINGS.band.label, 'Shift+O');
  await readKeyboardLayout({ getLayoutMap: async () => LAYOUTS.Russian });
  assert.equal(promptLabel('starmap', 'kbm'), '[ Т ]');
  assert.equal(BINDINGS.band.label, 'Shift+Щ');
  assert.equal(CONTROL_SHORTCUTS.find((row) => row.label === 'Local map').key, 'Ь');
  assert.equal(CONTROL_SHORTCUTS.find((row) => row.label === 'Pause').key, 'Esc / З');
  const state = createGameState(1);
  const fixed = controlSections(state).find(([heading]) => heading === 'Interface (fixed keys)')[1];
  assert.equal(fixed.find(([verb]) => verb === 'Help')[2], 'F1 / Р');
  state.ui.docked = true;
  const card = contextHelpRows(state, (action) => BINDINGS[action]?.label);
  assert.equal(card.find(([, verb]) => verb === 'Undock')[0], 'У');
});

test('a flight verb cannot be put on Help or Photo, whatever those keys print', () => {
  assert.equal(INTERFACE_KEY_OWNERS.get('KeyH'), 'Help');
  assert.equal(INTERFACE_KEY_OWNERS.get('KeyP'), 'Photo (in Pause)');
});
