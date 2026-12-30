// The hint lines are written in the simulation worker, where the UI's own prompt device is never
// set. They must read the pilot's device and bindings from the state, and each must say what to do.
import test from 'node:test';
import assert from 'node:assert/strict';

import { FIRST_USE_LINE, firstUseLine } from '../src/onboarding/firstUse.js';
import { getPromptDevice } from '../src/ui/bindings.js';

const pilot = (promptDevice, bindings = null, gamepad = undefined) => ({
  input: { promptDevice }, settings: { gameplay: {}, controls: { bindings, gamepad } },
});

test('a pad pilot is told pad buttons, whatever the UI module last saw', () => {
  assert.equal(getPromptDevice(), 'kbm');
  const pad = pilot('gamepad');
  assert.equal(firstUseLine('firstShieldDrop', pad), 'Shields are down. Hold L3 and get clear.');
  assert.equal(firstUseLine('firstStation', pad), 'In range. Press D-Pad Up to dock.');
  assert.equal(firstUseLine('firstGate', pad), 'Press View and plot a jump through the gate.');
  assert.equal(firstUseLine('masslineTractor', pad), 'Line holds. Hold LB + D-Pad Left to pull it in.');
  assert.match(firstUseLine('masslineHitchhiking', pad), /Press LT to let go/);
  assert.match(firstUseLine('bombPropulsion', pad), /Press Y to blow it/);
  assert.doesNotMatch(firstUseLine('masslineCadenceWinch', pad), /wheel/);
});

test('a rebound key is the key the line names', () => {
  const own = pilot('kbm', { tether: ['KeyP'], boost: ['KeyO'] });
  assert.match(firstUseLine('masslineSelfSling', own), /^Press P mid-swing/);
  assert.match(firstUseLine('firstShieldDrop', own), /Hold O and/);
});

test('a touch pilot is told the button on the glass', () => {
  const touch = pilot('touch');
  assert.equal(firstUseLine('firstStation', touch), 'In range. Tap Dock to trade and refit.');
  assert.equal(firstUseLine('firstGate', touch), 'Tap Map and plot a jump through the gate.');
  assert.match(firstUseLine('masslineHitchhiking', touch), /Tap Rope to let go/);
  assert.equal(firstUseLine('bombPropulsion', touch), 'Charge is behind you. Tap Bomb to blow it and ride the push.');
});

test('every line is a short finished sentence on every device', () => {
  for (const id of Object.keys(FIRST_USE_LINE)) {
    for (const state of [null, pilot('kbm'), pilot('gamepad'), pilot('touch')]) {
      const line = firstUseLine(id, state);
      assert.match(line, /^[A-Z][^{}]*[.!]$/, `${id}: ${line}`);
      assert.doesNotMatch(line, /undefined|null|unbound| {2}/i, `${id}: ${line}`);
      assert.ok(line.split(/\s+/).length <= 16, `${id} fits the card: ${line}`);
    }
  }
});
