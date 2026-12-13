import assert from 'node:assert/strict';
import test from 'node:test';

import { reelRebindText, reelUnboundHoldSentence } from '../src/systems/masslineInputGrammar.js';

// Owner ruling 2026-12-13: the Line key has no hold or throw; an unbound reel row says so and points at a binding.
test('an unbound reel row says the Line key only latches and lets go', () => {
  const sentence = reelUnboundHoldSentence();
  assert.match(sentence, /only latches and lets go/);
  assert.doesNotMatch(sentence, /throw/i);
  assert.equal(reelRebindText('reelIn', []), sentence);
  assert.equal(reelRebindText('reelOut', null), sentence);
  assert.equal(reelRebindText('reelIn', ['KeyW']), '');
  assert.equal(reelRebindText('fire', []), '');
});
