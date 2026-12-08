import assert from 'node:assert/strict';
import test from 'node:test';

import { MASSLINE_HOLD_S, reelRebindText, reelUnboundHoldSentence } from '../src/systems/masslineInputGrammar.js';

test('an unbound reel row names the hold path', () => {
  const sentence = reelUnboundHoldSentence();
  assert.match(sentence, /Hold the Line to reel in/, 'R17: hold = reel in');
  assert.match(sentence, /with S to pay out/, 'R17: hold + S = pay out');
  assert.match(sentence, new RegExp(String(MASSLINE_HOLD_S)));
  assert.match(sentence, /Let go to throw/, 'holding and letting go throws');
  assert.match(sentence, /lets go\./, 'short tap lets go');
  assert.equal(reelRebindText('reelIn', []), sentence);
  assert.equal(reelRebindText('reelOut', null), sentence);
  assert.equal(reelRebindText('reelIn', ['KeyW']), '');
  assert.equal(reelRebindText('fire', []), '');
});

test('the unbound reel sentence names the live reverse key, or the verb when reverse has none', () => {
  assert.match(reelUnboundHoldSentence('K'), /hold it with K to pay out/, 'a rebound reverse is the key named');
  assert.equal(reelRebindText('reelIn', [], 'K'), reelUnboundHoldSentence('K'));
  assert.match(reelUnboundHoldSentence(''), /hold it with reverse thrust to pay out/, 'never "with  to pay out"');
});
