import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KILN_LINES, kilnLinesFor, kilnRowMatches } from '../src/data/kilnLines.js';
import { FOUNDRY_KILN_LINES } from '../src/data/foundryKilnLines.js';
import { KILN_CRANE_LINE } from '../src/data/barks.js';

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
    assert.equal(row.perRun, 1, key);
    assert.equal(row.afterS, key.startsWith('pilot:') ? 45 : 0, key);
    assert.equal(typeof row.foundryOnly, 'boolean', key);
    assert.equal(row.lines.length, key.startsWith('throw:first:') ? 1 : 4, key);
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
  const row = { when: { cue: { not: 'a' } } };
  assert.equal(kilnRowMatches(row, { cue: 'a' }), false);
  assert.equal(kilnRowMatches(row, { cue: 'b' }), true);
  assert.equal(kilnLinesFor('pilot:nearMiss')[0], "Paint's extra.");
  assert.equal(kilnLinesFor('chain:big')[0], "The bar stopped pouring.");
  assert.equal(kilnLinesFor('breath:redraw')[0], 'Cut them yourself, then.');
  assert.equal(kilnLinesFor('breath:skip')[0], 'Suit yourself.');
  assert.equal(kilnLinesFor('boss:spoil')[0], "Wear it. It's still warm.");
  // Later on a hand is the pass; ending the break with the hand answered is not.
  assert.equal(kilnRowMatches(KILN_LINES['breath:skip'], { later: true, wave: 3 }), true);
  assert.equal(kilnRowMatches(KILN_LINES['breath:skip'], { wave: 3 }), false);
  assert.equal(KILN_LINES['breath:redraw'].on, 'run:pilotOfferRerolled');
  assert.equal(Object.keys(KILN_LINES).length, 20);
  for (const row of Object.values(KILN_LINES)) {
    assert.ok(!row.lines.includes(KILN_CRANE_LINE), 'kiln row repeats the first crane drop line');
  }
});

test('the staged Foundry\'s rows keep the same rules, and none of them is a line she already has', () => {
  const had = new Set(Object.values(KILN_LINES).flatMap((row) => row.lines).map(normalize));
  for (const [key, row] of Object.entries(FOUNDRY_KILN_LINES)) {
    assert.equal(KILN_LINES[key], undefined, key);
    assert.equal(row.lines.length, 4, key);
    for (const line of row.lines) {
      assert.ok(wordCount(line) <= 8 && !BANNED.test(line) && !SHOUTY.test(line) && !MY_ROOM_FLOOR.test(line), `${key}: ${line}`);
      assert.ok(!had.has(normalize(line)), `said before: ${line}`);
      had.add(normalize(line));
    }
  }
});
