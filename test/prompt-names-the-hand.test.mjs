// A prompt names the control for the device in the player's hands, after a rebind too, and never
// another device's key. One function answers for flight actions (resolveActionLabel) and one for
// interface actions (promptText).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { FLIGHT_ACTIONS } from '../src/data/inputContexts.js';
import { keyboardActionLabel, resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { resolveGamepadBindings } from '../src/systems/gamepad.js';
import {
  BINDINGS, onPromptControlsChanged, promptText, setGamepadPromptBindings, setPromptDevice,
} from '../src/ui/bindings.js';

const stateWith = (controls = {}, input) => ({ settings: { controls, gameplay: {} }, ...(input && { input }) });
const reset = () => { setPromptDevice('kbm'); setGamepadPromptBindings(null); };

test('a pad and a phone never read a keyboard key for a flight action', (t) => {
  t.after(reset);
  const state = stateWith();
  for (const device of ['gamepad', 'touch']) {
    setPromptDevice(device);
    for (const action of FLIGHT_ACTIONS) {
      const key = keyboardActionLabel(state, action);
      const label = resolveActionLabel(state, action);
      if (label) assert.notEqual(label, key, `${action} on ${device}`);
      assert.ok(!/\b(LMB|RMB|Shift|Tab|Num)\b/.test(label), `${action} on ${device}: ${label}`);
    }
  }
  assert.equal(resolveActionLabel(state, 'tether'), 'Rope');
  setPromptDevice('gamepad');
  assert.equal(resolveActionLabel(state, 'tether'), 'LT');
  assert.equal(resolveActionLabel(state, 'siteBeam'), 'D-Pad Left', 'the mining button runs the site beam');
  assert.equal(resolveActionLabel(state, 'jettisonLot'), 'D-Pad Down (Jettison)');
  setPromptDevice('kbm');
  assert.equal(resolveActionLabel(state, 'tether'), 'F');
});

test('a rebind on either device is what the prompt prints next', (t) => {
  t.after(reset);
  const state = stateWith({ bindings: { tether: ['KeyQ'] }, gamepad: { bindings: { massline: ['r1'], breakRoll: ['l2'] } } });
  setPromptDevice('kbm');
  assert.equal(resolveActionLabel(state, 'tether'), 'Q');
  setPromptDevice('gamepad');
  assert.equal(resolveActionLabel(state, 'tether'), 'RB');
  state.settings.controls.gamepad.bindings = { massline: [] };
  assert.equal(resolveActionLabel(state, 'tether', { empty: 'Rope' }), 'Rope', 'no button: the word, not the key');
});

test('the interface keys answer for the pad and the phone, or say nothing', (t) => {
  t.after(reset);
  setPromptDevice('gamepad');
  let repaints = 0;
  t.after(onPromptControlsChanged(() => { repaints += 1; }));
  assert.equal(promptText('starmap'), 'View');
  assert.equal(promptText('cargo'), 'D-Pad Down (Cargo bag)');
  assert.equal(promptText('drill'), 'D-Pad Down (Rover)');
  assert.equal(promptText('claimBase'), '', 'a pad has no such button');
  setGamepadPromptBindings(resolveGamepadBindings({ controls: { gamepad: { bindings: { map: ['home'], codex: [] } } } }));
  assert.equal(promptText('starmap'), 'Home');
  setPromptDevice('touch');
  assert.equal(promptText('starmap'), 'Star map');
  assert.equal(promptText('comms'), '');
  assert.equal(repaints, 2, 'a rebind and a change of hands both tell live prompts to repaint');
  for (const device of ['gamepad', 'touch']) for (const action of Object.keys(BINDINGS)) {
    const text = promptText(action, device);
    if (text) assert.notEqual(text, BINDINGS[action].label, `${action} on ${device}`);
  }
});

// Files that print the keyboard on purpose: the key lists, the keyboard branch of a prompt, and
// aria-keyshortcuts, which describe keys by definition.
const KEYBOARD_PAGES = new Set([
  'src/ui/bindings.js', 'src/ui/controlPrompts.js', 'src/ui/screens/help.js', 'src/ui/screens/settings.js',
  'src/ui/screens/pause.js', 'src/ui/hud.js', 'src/ui/drillEntry.js', 'src/ui/comms.js', 'src/ui/speakerCard.js',
  'src/ui/chart/chartInput.js', 'src/ui/chart/chartMinimap.js', 'src/ui/station/stationBindingMap.js',
]);
function* sources(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name).replace(/\\/g, '/');
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (path.endsWith('.js')) yield path;
  }
}
test('no other file prints an interface key by itself', () => {
  const found = [];
  for (const dir of ['src/ui', 'src/systems', 'src/missions', 'src/onboarding', 'src/world']) {
    for (const path of sources(dir)) {
      if (!KEYBOARD_PAGES.has(path) && /BINDINGS(\.\w+|\[[^\]]+\])\??\.label/.test(readFileSync(path, 'utf8'))) found.push(path);
    }
  }
  assert.deepEqual(found, [], 'use promptText(action) from src/ui/bindings.js');
});
