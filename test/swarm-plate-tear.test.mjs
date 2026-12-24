import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plateLeave, SWARM_PLATE_TEAR_S, SWARM_JUICE_CSS } from '../src/ui/swarmJuiceHud.js';

test('a vacant lane tears shut, a replacement or reduced motion cuts', () => {
  const el = { hidden: false, dataset: {} };
  assert.equal(plateLeave(el, false, '', 10, false), 'tearing');
  assert.equal(el.hidden, false);
  assert.equal(el.dataset.tear, '1');
  assert.equal(plateLeave(el, false, '', 10.05, false), 'tearing');
  assert.equal(plateLeave(el, false, '', 10 + SWARM_PLATE_TEAR_S, false), 'cut');
  assert.equal(el.hidden, true);
  for (const [beat, reduced] of [['card', false], ['', true]]) {
    plateLeave(el, true);
    plateLeave(el, false, '', 11);
    assert.equal(plateLeave(el, false, beat, 11, reduced), 'cut');
  }
  plateLeave(el, true);
  plateLeave(el, false, '', 12);
  assert.equal(plateLeave(el, true), 'shown');
  assert.equal(el.dataset.tear, undefined);
  const tear = SWARM_JUICE_CSS.split('@keyframes sf-sj-tear')[1].split('\n}')[0];
  assert.ok(tear.includes('clip-path:inset(0 0 100% 0)'));
  assert.ok(!tear.includes('opacity'));
});
