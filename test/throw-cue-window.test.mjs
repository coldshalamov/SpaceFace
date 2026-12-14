// Owner ruling 2026-12-13: the Rope key on a held body lets it go. The held-body cue names that press
// with the live binding on every device and never says THROW; there is no release window to light.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setPromptDevice } from '../src/ui/bindings.js';
import { verbChip } from '../src/ui/controlPrompts.js';
import { throwActionCue } from '../src/ui/throwCue.js';

test('the held-body cue names the let-go press on the current Line binding, per device', (t) => {
  t.after(() => setPromptDevice('kbm'));
  const state = { settings: { controls: { bindings: { tether: ['KeyQ'] } } } };
  setPromptDevice('kbm');
  assert.equal(verbChip(state, 'tether', 'ROPE'), 'Q · ROPE',
    'the held cue and the press chip share one grammar, and the Line says ROPE never LATCH');
  assert.equal(throwActionCue(state), 'Q · LET GO');

  setPromptDevice('touch');
  assert.equal(throwActionCue(state), 'TAP · LET GO', 'touch taps the Rope again; a flick is no throw');
  setPromptDevice('gamepad');
  assert.match(throwActionCue(state), /LET GO$/);
  for (const device of ['kbm', 'touch', 'gamepad']) {
    setPromptDevice(device);
    assert.doesNotMatch(throwActionCue(state), /THROW|RELEASE|ALIGN|FLICK/, `${device}: no throw words on the Rope`);
  }
});
