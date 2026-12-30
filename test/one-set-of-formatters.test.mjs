// Credits, spans of time and escaped text read the same on every screen that prints them.
import test from 'node:test';
import assert from 'node:assert/strict';

import { currentGameLocale, setGameLocale } from '../src/localization/sourceText.js';
import { describeOutfittingSpendConfirm } from '../src/ui/outfittingSpendConfirm.js';
import { fmtCredits } from '../src/ui/saveFeedback.js';
import { formatDuration } from '../src/ui/units.js';
import { escapeHtml } from '../src/ui/views/identity.js';

test('a span of time drops its empty tail, and the coarse form drops seconds from a minute up', () => {
  const rows = [
    [0, '0s', '0s'], [45.9, '45s', '45s'], [303, '5m 3s', '5m'], [3600, '1h', '1h'],
    [5400, '1h 30m', '1h 30m'], [90061, '25h 1m', '25h 1m'], [-4, '0s', '0s'], [undefined, '0s', '0s'],
  ];
  for (const [seconds, full, coarse] of rows) {
    assert.equal(formatDuration(seconds), full);
    assert.equal(formatDuration(seconds, { coarse: true }), coarse);
  }
});

test('escaped text is safe in a quoted attribute of either kind, and nothing stands for a missing value', () => {
  assert.equal(escapeHtml(`<b title="a" class='b'>&`), '&lt;b title=&quot;a&quot; class=&#39;b&#39;&gt;&amp;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(0), '0');
});

test('credits follow the game language wherever a presenter prints them', (t) => {
  const before = currentGameLocale();
  t.after(() => setGameLocale(before));
  const spend = () => describeOutfittingSpendConfirm({ name: 'Drill' }, 12000, { price: 11500 }).body;
  assert.match(spend(), /11,500 CR/);
  assert.equal(fmtCredits(12345), '12,345 cr');
  setGameLocale('de-DE');
  assert.match(spend(), /11\.500 CR/);
  assert.equal(fmtCredits(12345), '12.345 cr');
  assert.equal(fmtCredits(undefined), '', 'a save with no figure prints nothing, not zero');
});
