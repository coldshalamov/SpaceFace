import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KILN_LINES, kilnLinesFor, kilnRowMatches } from '../src/data/kilnLines.js';

const BANNED = /\b(thanks?|congratulations|successfully|select|mission complete|line|lines|massline|tether|waves?|arena|level|credits)\b|!/i;
const SHOUTY = /\b[A-Z]{4,}\b/;
const MY_ROOM_FLOOR = /\bmy (room|floor)\b/i;

function normalize(s) {
  return s.toLowerCase().replace(/[^\w\s]/g, '').trim().replace(/\s+/g, ' ');
}

function wordCount(s) {
  const filled = s.replaceAll('{item}', 'Hull wash').replaceAll('{short}', '40');
  return filled.split(/\s+/).filter(Boolean).length;
}

test('every kiln row is well formed', () => {
  const acrossRows = new Set();
  for (const [key, row] of Object.entries(KILN_LINES)) {
    assert.equal(typeof row.on, 'string', key);
    assert.ok(Number.isInteger(row.perRun) && row.perRun >= 1, key);
    assert.equal(typeof row.foundryOnly, 'boolean', key);
    assert.equal(row.lines.length, 8, key);
    const withinRow = new Set();
    for (const line of row.lines) {
      assert.ok(wordCount(line) <= 8, `${key}: ${line}`);
      assert.ok(!BANNED.test(line), `${key}: ${line}`);
      assert.ok(!SHOUTY.test(line), `${key}: ${line}`);
      assert.ok(!MY_ROOM_FLOOR.test(line), `${key}: ${line}`);
      const n = normalize(line);
      assert.ok(!withinRow.has(n), `${key} repeats a line: ${line}`);
      withinRow.add(n);
      assert.ok(!acrossRows.has(n), `line repeats across rows: ${line}`);
      acrossRows.add(n);
    }
  }
});

test('seed lines and row matching', () => {
  assert.equal(kilnLinesFor('seeker:returned')[0], 'Return to sender.');
  assert.equal(kilnLinesFor('throw:carom')[0], 'They do your work for you.');
  assert.equal(kilnRowMatches(KILN_LINES['rope:razor'], { classification: 'razor' }), true);
  assert.equal(kilnRowMatches(KILN_LINES['rope:razor'], { classification: 'clean' }), false);
  assert.equal(kilnRowMatches(KILN_LINES['throw:plough'], {}), true);
  const row = { when: { cue: { not: 'a' } } };
  assert.equal(kilnRowMatches(row, { cue: 'a' }), false);
  assert.equal(kilnRowMatches(row, { cue: 'b' }), true);
  assert.equal(kilnLinesFor('pilot:nearMiss')[0], "Paint's extra.");
  assert.equal(kilnLinesFor('chain:big')[0], "Somebody's showing off. Continue.");
  assert.equal(kilnRowMatches(KILN_LINES['chain:small'], { at: 25 }), true);
  assert.equal(kilnRowMatches(KILN_LINES['chain:small'], { at: 50 }), false);
  assert.equal(kilnRowMatches(KILN_LINES['chain:shatter'], { chain: 9 }), false);
  assert.equal(kilnRowMatches(KILN_LINES['chain:shatter'], { chain: 10 }), true);
  assert.equal(kilnLinesFor('breath:redraw')[0], 'Picky. I like picky.');
  assert.equal(kilnLinesFor('breath:skip')[0], 'Suit yourself.');
  assert.equal(kilnLinesFor('boss:spoil')[0], "Wear it. It's still warm.");
  assert.equal(kilnRowMatches(KILN_LINES['breath:skip'], { reason: 'skipped' }), true);
  assert.equal(kilnRowMatches(KILN_LINES['breath:skip'], { reason: 'draftless' }), false);
  assert.equal(Object.keys(KILN_LINES).length, 33);
});
