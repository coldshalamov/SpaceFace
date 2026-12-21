import test from 'node:test';
import assert from 'node:assert/strict';
import { TOW_RADIO_LINES, towRadioLineFor } from '../src/data/towRadio.js';
import { BARK_FACTIONS } from '../src/data/barks.js';

const BANNED = /\b(thanks?|congratulations|successfully|select|mission complete|line|lines|massline|tether|waves?|arena|level|credits)\b|!/i;
const CAPS_WORD = /\b[A-Z]{4,}\b/;

function wordCount(text) {
  const expanded = text.replaceAll('{item}', 'Hull wash').replaceAll('{short}', '40');
  return expanded.trim().split(/\s+/).filter(Boolean).length;
}

function normalized(text) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

test('tow radio keys match BARK_FACTIONS', () => {
  assert.deepEqual(Object.keys(TOW_RADIO_LINES).sort(), [...BARK_FACTIONS].sort());
});

test('each faction has exactly ten frozen strings', () => {
  assert.ok(Object.isFrozen(TOW_RADIO_LINES));
  for (const factionId of BARK_FACTIONS) {
    const list = TOW_RADIO_LINES[factionId];
    assert.ok(Array.isArray(list), `${factionId} is not an array`);
    assert.ok(Object.isFrozen(list), `${factionId} is not frozen`);
    assert.equal(list.length, 10, `${factionId} does not have ten lines`);
    for (const text of list) assert.equal(typeof text, 'string', `${factionId} line is not a string`);
  }
});

test('every tow radio line is at most ten words', () => {
  for (const [factionId, list] of Object.entries(TOW_RADIO_LINES)) {
    for (const text of list) {
      assert.ok(wordCount(text) <= 10, `${factionId}: "${text}" has more than ten words`);
    }
  }
});

test('no tow radio line uses a banned word or exclamation', () => {
  for (const [factionId, list] of Object.entries(TOW_RADIO_LINES)) {
    for (const text of list) {
      assert.ok(!BANNED.test(text), `${factionId}: "${text}" matches the banned pattern`);
    }
  }
});

test('no tow radio line contains a four-letter caps word', () => {
  for (const [factionId, list] of Object.entries(TOW_RADIO_LINES)) {
    for (const text of list) {
      assert.ok(!CAPS_WORD.test(text), `${factionId}: "${text}" contains a caps word`);
    }
  }
});

test('no tow radio line repeats within its faction', () => {
  for (const [factionId, list] of Object.entries(TOW_RADIO_LINES)) {
    const seen = new Set();
    for (const text of list) {
      const key = normalized(text);
      assert.ok(!seen.has(key), `${factionId}: "${text}" repeats a line in its list`);
      seen.add(key);
    }
  }
});

test('no tow radio line is shared between factions', () => {
  const owner = new Map();
  for (const [factionId, list] of Object.entries(TOW_RADIO_LINES)) {
    for (const text of list) {
      assert.ok(!owner.has(text), `"${text}" is shared by ${owner.get(text)} and ${factionId}`);
      owner.set(text, factionId);
    }
  }
});

test('towRadioLineFor picks by hash and skips recent lines', () => {
  assert.equal(towRadioLineFor('faction_scn', 0), 'Towing without a permit. Noted. Not stopped.');
  assert.equal(towRadioLineFor('faction_nobody', 3), null);
  assert.equal(
    towRadioLineFor('faction_scn', 0, [TOW_RADIO_LINES.faction_scn[0]]),
    TOW_RADIO_LINES.faction_scn[1],
  );
  assert.equal(towRadioLineFor('faction_scn', 0, [...TOW_RADIO_LINES.faction_scn]), null);
});
