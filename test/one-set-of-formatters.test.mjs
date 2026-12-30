// Credits, spans of time and escaped text read the same on every screen that prints them.
import test from 'node:test';
import assert from 'node:assert/strict';

import { currentGameLocale, setGameLocale } from '../src/localization/sourceText.js';
import { describeOutfittingSpendConfirm } from '../src/ui/outfittingSpendConfirm.js';
import { formatDuration } from '../src/ui/units.js';
import { vitalValueHtml } from '../src/ui/orrery/stationLayouts.js';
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
  setGameLocale('de-DE');
  assert.match(spend(), /11\.500 CR/);
});

test('a station reading splits at its slash in a language that groups with a space', () => {
  assert.match(vitalValueHtml('12\u202f345 / 20\u202f000', escapeHtml), /^<b class="orr-vnum">12\u202f345<\/b>/);
  assert.match(vitalValueHtml('86 / 100', escapeHtml), /^<b class="orr-vnum">86<\/b>/);
  assert.match(vitalValueHtml('Credit line open', escapeHtml), /is-word/);
});
