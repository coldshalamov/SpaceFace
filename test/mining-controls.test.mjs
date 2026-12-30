// The mine answers to the pilot's own keys: driving wins a contested letter, the action that
// loses it moves to a free one, and everything printed names the key that works.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAsteroidController, MODES } from '../src/ui/asteroid/asteroidController.js';
import { createMiningInput } from '../src/ui/asteroid/miningInput.js';
import { resolveMiningControls } from '../src/ui/asteroid/miningControls.js';
import { createMiningPad } from '../src/ui/asteroid/miningPad.js';
import { createMiningTouch } from '../src/ui/asteroid/miningTouch.js';
import { helpDrawerRows } from '../src/ui/asteroid/asteroidScreen.js';
import { resolveDrillControlMap } from '../src/ui/screens/drill.js';
import { installDom } from './helpers/mini-dom.mjs';

const key = (code, extra = {}) => ({
  code, repeat: false, stopped: 0, prevented: 0,
  preventDefault() { this.prevented += 1; },
  stopImmediatePropagation() { this.stopped += 1; },
  ...extra,
});

const mapFor = (bindings) => resolveDrillControlMap({ settings: { controls: { bindings } } });

function harness({ bindings = {}, armed = false } = {}) {
  const calls = [];
  const note = (name) => (...args) => { calls.push(args.length ? [name, ...args] : [name]); };
  const drill = {
    active: true, chargeArmed: armed, avatar: { col: 5, row: 5, isDrilling: true },
    field: Array.from({ length: 40 }, () => Array.from({ length: 60 }, () => ({ type: 'rock', hp: 9 }))),
  };
  const ticks = [];
  const controller = createAsteroidController({
    drillSys: { tickInput: (held) => { ticks.push({ ...held }); } },
    getDrillState: () => drill,
    controlMap: mapFor(bindings),
    hooks: {
      onScan: note('scan'), onCharge: note('charge'), onChargePayload: note('payload'),
      onChargeCancel: () => { drill.chargeArmed = false; calls.push(['chargeCancel']); },
      onPlace: () => calls.push(['place']), onRemove: () => calls.push(['remove']),
      onCyclePalette: note('cycle'), onZoom: note('zoom'), onLens: note('lens'),
      onSelectPalette: (i) => { if (i > 3) return false; calls.push(['pick', i]); return true; },
    },
  });
  const view = { ready: true, drawer: false };
  const input = createMiningInput({
    controller,
    ready: () => view.ready,
    drawerOpen: () => view.drawer,
    inDrawer: (target) => target === 'drawer',
    isNativeControl: (target) => target === 'button',
    cycleDrawer: note('cycleDrawer'),
    closeDrawer: () => { view.drawer = false; calls.push(['closeDrawer']); },
    releaseSiteZoom: note('releaseZoom'),
    hideLens() {},
    exit: () => calls.push(['exit']),
  });
  const did = () => calls.splice(0).filter(([name]) => name !== 'releaseZoom').map((c) => c.join(':'));
  return { drill, controller, input, view, calls, did, ticks };
}

test('driving keys on B and R drive, and Build and Charge stay reachable on free keys', () => {
  const h = harness({ bindings: { yawLeft: ['KeyB'], yawRight: ['KeyR'] } });
  h.input.onKeyDown(key('KeyB'));
  assert.equal(h.ticks.at(-1).left, true, 'B drives left');
  h.input.onKeyUp(key('KeyB'));
  h.input.onKeyDown(key('KeyR'));
  assert.equal(h.ticks.at(-1).right, true, 'R drives right');
  h.input.onKeyUp(key('KeyR'));
  assert.equal(h.controller.state.mode, MODES.DRIVE);
  assert.deepEqual(h.did(), []);

  const { controls } = h.controller;
  const build = `Key${controls.label('build', 'kbm')}`;
  const charge = `Key${controls.label('charge', 'kbm')}`;
  assert.notEqual(build, charge);
  h.input.onKeyDown(key(charge));
  assert.deepEqual(h.did(), ['charge']);
  h.input.onKeyDown(key(build));
  assert.equal(h.controller.state.mode, MODES.BUILD);

  const rows = helpDrawerRows(controls, 'kbm');
  assert.equal(rows.find((r) => r.label === 'Build mode').keys, controls.label('build', 'kbm'));
  assert.match(rows.find((r) => /^Bore charge/.test(r.label)).label,
    new RegExp(`— ${controls.label('charge', 'kbm')} again sets it`));
});

test('every action keeps a key of its own when driving takes the whole action cluster', () => {
  const taken = ['KeyB', 'KeyR', 'KeyQ', 'KeyE', 'KeyX', 'Delete', 'KeyZ', 'KeyV', 'Enter', 'Space', 'Digit1', 'KeyF'];
  const controls = resolveMiningControls({ left: taken.slice(0, 3), right: taken.slice(3, 6), up: taken.slice(6, 9), down: taken.slice(9), scan: ['KeyG'] });
  const names = ['build', 'charge', 'prev', 'next', 'act', 'remove', 'zoom', 'lens'];
  const labels = names.map((name) => controls.label(name, 'kbm'));
  assert.equal(new Set(labels).size, names.length);
  for (const code of taken) assert.equal(controls.actionFor(code).name, 'move');
  assert.equal(controls.actionFor('KeyG').name, 'survey');
  assert.equal(controls.pickLabel(0), '', 'a palette number that drives is not printed');
  assert.equal(controls.pickLabel(1), '2');
});

test('Escape and Tab are never given away', () => {
  const controls = resolveMiningControls({ left: ['Escape'], right: ['Tab'], up: [], down: ['KeyS'] });
  assert.equal(controls.actionFor('Escape'), null);
  assert.equal(controls.actionFor('Tab'), null);
});

test('a rebind made between two visits reaches the mine, and the old hold is let go', () => {
  const h = harness();
  h.input.onKeyDown(key('KeyS'));
  assert.equal(h.ticks.at(-1).down, true);
  h.controller.setControlMap(mapFor({ reverse: ['KeyK'] }));
  assert.equal(h.ticks.at(-1).down, false);
  h.input.onKeyDown(key('KeyS'));
  assert.equal(h.ticks.at(-1).down, false);
  h.input.onKeyDown(key('KeyK'));
  assert.equal(h.ticks.at(-1).down, true);
});

test('Help lists the lens, and the lens and zoom keys go through the controller', () => {
  const h = harness();
  assert.ok(helpDrawerRows(h.controller.controls, 'kbm').some((r) => r.keys === 'V' && /faces/.test(r.label)));
  const lens = key('KeyV');
  h.input.onKeyDown(lens);
  h.input.onKeyDown(key('KeyV', { repeat: true }));
  h.input.onKeyDown(key('KeyV', { ctrlKey: true }));
  h.input.onKeyDown(key('KeyZ'));
  assert.deepEqual(h.did(), ['lens', 'zoom']);
  assert.equal(lens.stopped, 1);
});

test('Back undoes one layer at a time, and a held Escape does not run through them all', () => {
  const h = harness({ armed: true });
  h.controller.state.mode = MODES.DRIVE;
  h.view.drawer = true;
  h.input.onKeyDown(key('Escape'));
  assert.deepEqual(h.did(), ['closeDrawer']);
  h.input.onKeyDown(key('Escape', { repeat: true }));
  assert.deepEqual(h.did(), []);
  h.input.onKeyDown(key('Escape'));
  assert.deepEqual(h.did(), ['chargeCancel']);
  h.input.command('build');
  h.input.onKeyDown(key('Escape'));
  assert.equal(h.controller.state.mode, MODES.DRIVE);
  assert.deepEqual(h.did(), []);
  h.input.onKeyDown(key('Escape'));
  assert.deepEqual(h.did(), ['exit']);
});

test('Tab turns the drawers, but walks the controls of an open one', () => {
  const h = harness();
  const tab = key('Tab');
  h.input.onKeyDown(tab);
  assert.deepEqual([tab.prevented, tab.stopped], [1, 1]);
  h.input.onKeyDown(key('Tab', { shiftKey: true }));
  assert.deepEqual(h.did(), ['cycleDrawer:1', 'cycleDrawer:-1']);
  h.view.drawer = true;
  const inside = key('Tab', { target: 'drawer' });
  h.input.onKeyDown(inside);
  h.input.onKeyDown(key('KeyR', { target: 'drawer' }));
  assert.equal(inside.prevented, 0);
  assert.deepEqual(h.did(), [], 'keys typed into a drawer are not driving');
});

test('a loading board takes Build and Back from any device and nothing else', () => {
  const h = harness();
  h.view.ready = false;
  const early = key('KeyR');
  h.input.onKeyDown(early);
  assert.deepEqual([early.prevented, early.stopped], [1, 1]);
  assert.equal(h.input.press('pad', 'down'), false);
  assert.equal(h.input.command('charge'), false);
  assert.equal(h.ticks.some((t) => t.down), false);
  assert.deepEqual(h.did(), []);
  assert.equal(h.input.command('build'), true);
  assert.equal(h.controller.state.mode, MODES.BUILD);
});

test('work drops the opening site zoom to work zoom; zoom and Back leave it to the player', () => {
  const h = harness();
  h.input.press('pad', 'down');
  h.input.command('zoom');
  h.input.command('charge');
  h.input.command('back');
  assert.deepEqual(h.calls.filter(([name]) => name === 'releaseZoom').map((c) => c[1]), [true, false, true, false]);
});

test('Enter on one of the screen\'s own buttons presses that button only', () => {
  const h = harness({ armed: true });
  const enter = key('Enter', { target: 'button' });
  h.input.onKeyDown(enter);
  assert.deepEqual([enter.prevented, enter.stopped], [0, 1]);
  assert.deepEqual(h.did(), []);
});

test('Build mode: numbers pick, the cycle keys walk the palette, act places, remove dismantles', () => {
  const h = harness();
  const unowned = key('Digit9');
  h.input.onKeyDown(unowned);
  assert.equal(unowned.prevented, 0, 'a number with no palette key is left to the rest of the page');
  h.input.onKeyDown(key('Digit2'));
  assert.equal(h.controller.state.mode, MODES.BUILD);
  for (const code of ['KeyQ', 'KeyE', 'Enter', 'Space', 'KeyX', 'Delete', 'KeyR', 'KeyC']) h.input.onKeyDown(key(code));
  assert.deepEqual(h.did(), ['pick:1', 'cycle:-1', 'cycle:1', 'place', 'place', 'remove', 'remove']);
});

const A = 0, B = 1, X = 2, Y = 3, RB = 5, VIEW = 8, DOWN = 13, LEFT = 14;
function padHarness(options) {
  const h = harness(options);
  const pad = createMiningPad({
    input: h.input, controller: h.controller,
    toControls: () => h.calls.push(['toControls']), toBoard: () => h.calls.push(['toBoard']),
  });
  const send = (buttons = [], { axes = [0, 0], onBoard = true } = {}) => {
    pad.tick();
    return pad.sample({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i) })) }, onBoard);
  };
  const tap = (button) => { send([button]); send(); };
  const held = () => { h.controller.tick(1 / 60); return Object.entries(h.ticks.at(-1)).filter(([, on]) => on).map(([name]) => name); };
  return { ...h, pad, send, tap, held };
}

test('pad: a held D-pad drives until it is let go', () => {
  const h = padHarness();
  h.send();
  h.send([DOWN]);
  assert.deepEqual(h.held(), ['down']);
  h.send([DOWN]);
  assert.deepEqual(h.held(), ['down']);
  h.send();
  assert.deepEqual(h.held(), []);
});

test('pad: the stick needs a firm push and does not chatter near the threshold', () => {
  const h = padHarness({ bindings: {} });
  h.controller.command('build');
  const start = h.controller.state.cursor.row;
  h.send();
  h.send([], { axes: [0.1, 0.4] });
  assert.equal(h.controller.state.cursor.row, start);
  for (const y of [0.6, 0.45, 0.52, 0.4, 0.55]) h.send([], { axes: [0.1, y] });
  assert.equal(h.controller.state.cursor.row, start + 1, 'one push is one cell');
});

test('pad: what was already held on arrival waits for a fresh press', () => {
  const h = padHarness();
  h.send([DOWN, X]);
  h.send([DOWN, X]);
  assert.deepEqual(h.held(), []);
  assert.deepEqual(h.did(), []);
  h.send();
  h.send([DOWN, X]);
  assert.deepEqual(h.held(), ['down']);
  assert.deepEqual(h.did(), ['charge']);
});

test('pad: unplugging it, or a dialog taking it, stops the rover', () => {
  const h = padHarness();
  h.send();
  h.send([LEFT]);
  assert.deepEqual(h.held(), ['left']);
  for (let i = 0; i < 6; i += 1) h.pad.tick();
  assert.deepEqual(h.held(), []);
  h.send([LEFT]);
  assert.deepEqual(h.held(), [], 'and the same hold does not start it again');
});

test('pad: A surveys, sets an aimed charge, and places in Build; X charges or dismantles', () => {
  const h = padHarness();
  h.send();
  h.tap(A);
  h.tap(X);
  h.drill.chargeArmed = true;
  h.tap(A);
  h.drill.chargeArmed = false;
  h.tap(Y);
  assert.equal(h.controller.state.mode, MODES.BUILD);
  h.tap(A);
  h.tap(X);
  h.tap(RB);
  assert.deepEqual(h.did(), ['scan', 'charge', 'charge', 'place', 'remove', 'cycle:1']);
});

test('pad: B cancels the charge, then Build, then leaves once', () => {
  const h = padHarness({ armed: true });
  h.send();
  h.tap(B);
  assert.deepEqual(h.did(), ['chargeCancel']);
  h.tap(Y);
  h.tap(B);
  assert.equal(h.controller.state.mode, MODES.DRIVE);
  assert.deepEqual(h.did(), []);
  h.send([B]);
  h.send([B]);
  assert.deepEqual(h.did(), ['exit']);
});

test('pad: View hands the pad to the screen buttons and back', () => {
  const h = padHarness();
  h.send();
  h.send([DOWN]);
  h.send([DOWN, VIEW]);
  assert.deepEqual(h.did(), ['toControls']);
  assert.equal(h.send([DOWN], { onBoard: false }), false, 'the shared focus navigation takes it');
  assert.deepEqual(h.held(), [], 'the rover stops while the pilot is on the buttons');
  assert.equal(h.send([A], { onBoard: false }), false);
  h.send([A]);
  assert.deepEqual(h.did(), [], 'the press that worked a button does not also survey');
  h.send([VIEW], { onBoard: false });
  assert.deepEqual(h.did(), ['toBoard']);
});

test('controls are named for the device in hand', () => {
  const { controls } = harness().controller;
  assert.deepEqual(['move', 'survey', 'charge', 'build', 'back'].map((n) => controls.label(n, 'gamepad')), ['D-pad', 'A', 'X', 'Y', 'B']);
  assert.equal(controls.directionLabel('down', 'gamepad'), '↓');
  assert.equal(controls.buildHint('touch'), 'Tap a cell to place. Drive returns to driving.');
  assert.equal(controls.buildHint('kbm'), 'Click or Enter places. B returns to driving.');
  for (const device of ['kbm', 'gamepad', 'touch']) {
    for (const row of helpDrawerRows(controls, device)) assert.ok(row.keys && !/undefined/.test(row.keys + row.label), `${device}: ${row.label}`);
  }
});

test('touch: a held arrow drives with that finger, and the verbs follow the mode', () => {
  const dom = installDom();
  try {
    const h = harness();
    const host = dom.document.createElement('div');
    const touch = createMiningTouch(host, h.input);
    const find = (label) => touch.root.querySelectorAll('button').find((b) => b.getAttribute('aria-label') === label);
    const fire = (el, type, pointerId = 1) => { for (const fn of el.listeners[type]) fn({ pointerId, preventDefault() {} }); };
    const held = () => { h.controller.tick(1 / 60); return Object.entries(h.ticks.at(-1)).filter(([, on]) => on).map(([name]) => name); };
    touch.sync(false, false);
    fire(find('Drive down'), 'pointerdown', 1);
    assert.deepEqual(held(), ['down']);
    fire(find('Drive left'), 'pointerdown', 2);
    assert.deepEqual(held(), ['left']);
    fire(find('Drive left'), 'pointercancel', 2);
    assert.deepEqual(held(), ['down'], 'the finger still down takes over');
    fire(find('Drive down'), 'pointerup', 1);
    assert.deepEqual(held(), []);

    const words = () => touch.root.querySelectorAll('.aw-touch-verb').filter((b) => !b.hidden).map((b) => b.textContent);
    assert.deepEqual(words(), ['Survey', 'Charge', 'Build', 'Zoom']);
    h.drill.chargeArmed = true;
    touch.sync(false, true);
    assert.deepEqual(words(), ['Survey', 'Set', 'Payload', 'Cancel', 'Build', 'Zoom']);
    find('Put the charge away').click();
    find('Build mode').click();
    touch.sync(true, false);
    assert.deepEqual(words(), ['Place', 'Remove', 'Lens', 'Drive', 'Zoom']);
    find('Dismantle at the cursor').click();
    assert.deepEqual(h.did(), ['chargeCancel', 'remove']);
  } finally { dom.restore(); }
});
