import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGamepad, resolveGamepadBindings } from '../src/systems/gamepad.js';
import { createUiInput } from '../src/ui/input.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';
import { promptLabel, setPromptDevice, setGamepadPromptBindings } from '../src/ui/bindings.js';
import { GAMEPAD_REBINDABLE, GAMEPAD_REBIND_LABELS } from '../src/ui/screens/settings.js';
import { flightBearingAngle } from '../src/ui/flightViewProjection.js';

function fixture(custom = null) {
  const originals = new Map();
  const install = (name, value) => {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const element = { style: {}, dataset: {}, classList: { add() {}, remove() {}, contains: () => false },
    addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
    closest: () => null, contains: () => false };
  const keys = [], presses = [];
  install('document', { body: element, documentElement: element, activeElement: null,
    getElementById: () => element, querySelector: () => null,
    addEventListener(type, fn) { if (type === 'keydown') keys.push(fn); if (type === 'mousedown') presses.push(fn); }, removeEventListener() {} });
  install('window', { addEventListener() {}, removeEventListener() {} });
  const pad = { id: 'chase-toggle', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  install('navigator', { getGamepads: () => [pad] });
  const player = { id: 1, alive: true };
  const state = { tick: 1, simTime: 0, mode: 'flight', timeScale: 1, ui: {}, input: {}, playerId: 1,
    player: {}, entities: new Map([[1, player]]),
    settings: { gameplay: { steeringView: 'overhead' }, controls: { gamepad: { enabled: true, bindings: custom || undefined } } } };
  const bus = createBus(), events = [], opened = [];
  bus.on('race:toggleView', p => { events.push(p); toggleSteeringView(state, bus); });
  let modal = false;
  const manager = { isOpen: () => modal, top: () => modal ? 'settings' : null,
    getActiveScreenDef: () => modal ? { id: 'settings' } : null, pushScreen: id => opened.push(id),
    popScreen() {}, locked: () => false };
  const gp = createGamepad({ state, bus });
  const ui = createUiInput({ state, bus, gamepad: gp }, manager);
  const tick = () => { state.tick++; gp.tick(1 / 60, state, null); ui.tick(1 / 60); };
  tick();
  return { state, gp, events, opened, player, tick,
    switchView(extra) {
      const ev = { key: '\\', code: 'Backslash', preventDefault() {}, stopPropagation() { this.cancelBubble = true; }, ...extra };
      for (const fn of keys) fn(ev);
    },
    press(button) { for (const fn of presses) fn({ type: 'mousedown', button, target: null, preventDefault() {} }); },
    modal(value) { modal = value; },
    buttons(...indices) { for (let i = 0; i < pad.buttons.length; i++) pad.buttons[i] = { pressed: indices.includes(i), value: indices.includes(i) ? 1 : 0 }; tick(); },
    dispose() { ui.dispose(); for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original); else delete globalThis[name];
    } setPromptDevice('kbm'); setGamepadPromptBindings(null); },
  };
}

test('Backslash reaches the camera in both flights, including while boosting', () => {
  const f = fixture();
  try {
    f.switchView();
    assert.equal(f.state.settings.gameplay.steeringView, 'racing');
    f.state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
    f.switchView({ repeat: true });
    f.switchView({ ctrlKey: true });
    assert.equal(f.events.length, 1);
    f.switchView({ shiftKey: true, key: '|' });
    assert.equal(f.state.settings.gameplay.steeringView, 'overhead');
    assert.equal(f.events.length, 2);
  } finally { f.dispose(); }
});

test('a click of the mouse wheel changes the view in flight and nowhere else', () => {
  const f = fixture();
  try {
    f.press(1);
    assert.equal(f.state.settings.gameplay.steeringView, 'racing');
    f.press(0); f.press(2);
    assert.equal(f.events.length, 1, 'the fire and telekinesis buttons leave it alone');
    f.modal(true); f.press(1); f.modal(false);
    f.state.ui.fieldBuildActive = true; f.press(1); f.state.ui.fieldBuildActive = false;
    assert.equal(f.events.length, 1);
    f.press(1);
    assert.equal(f.state.settings.gameplay.steeringView, 'overhead');
  } finally { f.dispose(); }
});

test('R3 switches once per press and leaves LB + R3 for targeting', () => {
  const f = fixture();
  try {
    f.buttons(11);
    assert.equal(f.state.settings.gameplay.steeringView, 'racing');
    assert.equal(f.events.length, 1);
    assert.equal(f.gp.actions.map.pressed, false);
    assert.deepEqual(f.opened, []);
    f.tick(); assert.equal(f.events.length, 1, 'holding is not a repeated toggle');
    f.buttons(); f.buttons(4, 11);
    assert.equal(f.events.length, 1, 'target cycling does not change the camera');
    f.buttons(); f.buttons(11);
    assert.equal(f.state.settings.gameplay.steeringView, 'overhead');
    assert.equal(f.events.length, 2);
  } finally { f.dispose(); }
});

test('camera toggle is inert behind menus, dock, photo mode, and death', () => {
  for (const block of [f => f.modal(true), f => { f.state.ui.docked = true; },
    f => { f.state.render = { photoMode: { active: true } }; },
    f => { f.state.input.blocked = true; }, f => { f.player.alive = false; }]) {
    const f = fixture();
    try {
      block(f); f.buttons(11);
      assert.equal(f.events.length, 0);
      assert.equal(f.state.settings.gameplay.steeringView, 'overhead');
    } finally { f.dispose(); }
  }
});

test('camera toggle is remappable and its prompt follows controller and touch devices', () => {
  assert.ok(GAMEPAD_REBINDABLE.includes('steeringView'));
  assert.equal(GAMEPAD_REBIND_LABELS.steeringView, 'Chase / overhead camera');
  const f = fixture({ steeringView: ['l1+home'] });
  try {
    f.buttons(11); assert.equal(f.events.length, 0, 'R3 no longer owns the view');
    f.buttons(); f.buttons(4, 16);
    assert.equal(f.state.settings.gameplay.steeringView, 'racing');
    setGamepadPromptBindings(resolveGamepadBindings(f.state.settings)); setPromptDevice('gamepad');
    assert.equal(promptLabel('steeringView'), '[ LB + Home ]');
    setPromptDevice('touch'); assert.equal(promptLabel('steeringView'), '[ View ]');
    setPromptDevice('kbm'); assert.equal(promptLabel('steeringView'), '[ \\ ]');
  } finally { f.dispose(); }
});

test('bearing stays with the displayed camera at a switch and reversal', () => {
  const player = { pos: { x: 0, z: 0 }, rot: 0 };
  const landmark = { x: 100, z: 0 }; // fixed landmark on the ship nose line (+X)
  const camWith = (m8, m10) => {
    const elements = new Array(16).fill(0);
    elements[8] = m8; elements[10] = m10;
    return { obj: { matrixWorld: { elements } } };
  };
  const overheadCam = camWith(0, 1);   // looking -Z (overhead tactical pose)
  const chaseCam = camWith(-1, 0);     // looking +X (stern/chase pose, nose line)
  const mkState = (view, camera) => ({ settings: { gameplay: { steeringView: view, steeringViewChosen: true } }, camera });
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const overheadBearing = flightBearingAngle(mkState('overhead', overheadCam), player, landmark);
  const atSwitchStart = flightBearingAngle(mkState('racing', overheadCam), player, landmark);
  assert.ok(Math.abs(wrap(atSwitchStart - overheadBearing)) < 1e-9,
    `no bearing jump at the toggle instant (picture unchanged): overhead ${overheadBearing} vs switch-start ${atSwitchStart}`);
  const chaseBearing = flightBearingAngle(mkState('racing', chaseCam), player, landmark);
  const halfReverse = flightBearingAngle(mkState('overhead', chaseCam), player, landmark);
  assert.ok(Math.abs(wrap(halfReverse - chaseBearing)) < 1e-9,
    `half-reverse still reads the displayed chase pose: chase ${chaseBearing} vs half-reverse ${halfReverse}`);
});
