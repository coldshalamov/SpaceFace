import assert from 'node:assert/strict';
import test from 'node:test';
import { controlPrompt, verbChipKey } from '../src/ui/controlPrompts.js';
import { getPromptDevice, setPromptDevice, setGamepadPromptBindings } from '../src/ui/bindings.js';
import { readKeyboardLayout, resolveActionCodes } from '../src/data/inputBindingLabels.js';
import { GAMEPAD_DEFAULT_BINDINGS } from '../src/systems/gamepad.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { buildSwarmRoundCard } from '../src/ui/swarmTeaching.js';

test('live prompts follow the physical layout, remapped pad, and phone gestures', async t => {
  const original = getPromptDevice();
  t.after(async () => {
    setPromptDevice(original); setGamepadPromptBindings(null);
    await readKeyboardLayout(null);
  });
  const state = { run: { ruleset: SWARM_RULESET }, settings: { controls: { bindings: { tether: ['KeyQ'] } } } };
  setPromptDevice('kbm');
  await readKeyboardLayout({ getLayoutMap: async () => new Map([['KeyQ', 'a']]) });
  assert.equal(controlPrompt('rope', 'kbm', state), 'A');
  assert.deepEqual(resolveActionCodes(state, 'tether'), ['KeyQ']);
  assert.equal(verbChipKey(state, 'tether'), 'A');
  assert.equal(controlPrompt('telekinesis'), 'RMB');
  await readKeyboardLayout({ getLayoutMap: async () => { throw Error('denied'); } });
  assert.equal(verbChipKey(state, 'tether'), 'Q');
  setPromptDevice('gamepad');
  assert.equal(controlPrompt('telekinesis'), 'LB + X');
  assert.equal(controlPrompt('rope'), 'LT');
  setGamepadPromptBindings({ ...GAMEPAD_DEFAULT_BINDINGS, telekinesis: ['r1+action'], fire: ['l2'] });
  assert.match(buildSwarmRoundCard(state, 2, 'telekinesis').line, /RB \+ X.*LT/);
  assert.match(controlPrompt('combat'), /LT fire/);
  setPromptDevice('touch');
  for (const action of ['telekinesis','tether','cycleTarget','cycleObject','throw','fire','boost','brake','chart','pause']) {
    const touch = controlPrompt(action);
    assert.ok(touch && !/\b(?:RMB|LMB|Esc|Shift|Tab|LB|RT|LT)\b/.test(touch), action);
  }
  assert.match(buildSwarmRoundCard(state, 2, 'telekinesis').line, /Drag Fire and lift/);
});
