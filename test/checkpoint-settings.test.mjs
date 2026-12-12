import assert from 'node:assert/strict';
import test from 'node:test';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { input } from '../src/systems/input.js';
import { createGamepad, resolveGamepadBindings, gamepadGlyphForName } from '../src/systems/gamepad.js';
import { gamepadGlyphForAction } from '../src/ui/bindings.js';
import { resolveActionLabel } from '../src/data/inputBindingLabels.js';

test('the current device wins over a conflicting saved chord, including explicit unbinds', async t => {
  const { state, sim, save } = checkpointFlight(t);
  state.settings.controls.bindings = { tether: ['KeyJ'] };
  state.settings.controls.gamepad.bindings = { fire: ['l1+action'], massline: ['alt'] };
  assert.equal(await save.saveAsync('old'), true);
  state.settings.controls.bindings = { tether: ['KeyR'], deployWell: ['KeyY'], shove: [], deployRepulsor: ['KeyT'] };
  state.settings.controls.gamepad.bindings = { massline: ['l1+action'], pull: [], deployWell: ['alt'] };
  assert.equal(save._writeProfileSettings(), true);
  let restores = 0;
  sim.bus.on('settings:restored', () => restores++);
  assert.ok(await save.load('old'));
  assert.equal(restores, 1);
  const controls = state.settings.controls;
  assert.deepEqual(controls.bindings.pull, ['KeyY']);
  assert.deepEqual(controls.bindings.shove, []);
  assert.deepEqual(controls.gamepad.bindings.pull, []);
  assert.equal(controls.gamepad.bindings.fire, undefined);
  assert.equal(resolveActionLabel(state, 'tether'), 'R');
  assert.equal(input._held.call({ _keys: { KeyR: true } }, state, 'tether'), true);
  assert.equal(input._held.call({ _keys: { KeyJ: true } }, state, 'tether'), false);
  const map = resolveGamepadBindings(state.settings);
  assert.equal(gamepadGlyphForAction('tether', map), gamepadGlyphForName('l1+action'));
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const pad = { id: 'Test pad', mapping: 'standard', index: 0, connected: true, timestamp: 1,
    axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [pad] } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  });
  const gp = createGamepad({ state, bus: sim.bus });
  gp.tick(1 / 60, state);
  pad.buttons[4] = pad.buttons[2] = { pressed: true, touched: true, value: 1 };
  pad.timestamp++;
  state.tick++;
  gp.tick(1 / 60, state);
  assert.equal(gp.actions.massline.held, true);
  assert.equal(gp.actions.fire.held, false);
  gp.destroy?.();
});
