import test from 'node:test';
import assert from 'node:assert/strict';
import { PIT_LOUDSPEAKER, pitPaLineAt } from '../src/data/pitLoudspeaker.js';
import { SWARM_LADDER_ARENA_ORDER } from '../src/data/swarmLadder.js';
import { STATION_LIFE_AUDIO_RECIPES } from '../src/data/stationLifeAudio.js';

const BANNED = /\b(thanks?|congratulations|successfully|select|mission complete|line|lines|massline|tether|waves?|arena|level|credits)\b|!/i;
const CAPS_WORD = /\b[A-Z]{4,}\b/;

function wordCount(text) {
  const expanded = text.replaceAll('{item}', 'Hull wash').replaceAll('{short}', '40');
  return expanded.trim().split(/\s+/).filter(Boolean).length;
}

function normalized(text) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

test('pit loudspeaker keys match the swarm ladder arena order', () => {
  assert.deepEqual(Object.keys(PIT_LOUDSPEAKER), [...SWARM_LADDER_ARENA_ORDER]);
  assert.deepEqual([...SWARM_LADDER_ARENA_ORDER], ['helios_core', 'lagrange_crucible', 'cryo_drift']);
});

test('each room has its frozen line count', () => {
  assert.ok(Object.isFrozen(PIT_LOUDSPEAKER));
  const expected = { helios_core: 36, lagrange_crucible: 12, cryo_drift: 12 };
  for (const [arenaId, count] of Object.entries(expected)) {
    const room = PIT_LOUDSPEAKER[arenaId];
    assert.ok(Object.isFrozen(room), `${arenaId} is not frozen`);
    assert.ok(Array.isArray(room.lines), `${arenaId} lines is not an array`);
    assert.ok(Object.isFrozen(room.lines), `${arenaId} lines is not frozen`);
    assert.equal(room.lines.length, count, `${arenaId} does not have ${count} lines`);
    for (const text of room.lines) assert.equal(typeof text, 'string', `${arenaId} line is not a string`);
  }
});

test('every pit loudspeaker line is at most ten words', () => {
  for (const [arenaId, room] of Object.entries(PIT_LOUDSPEAKER)) {
    for (const text of room.lines) {
      assert.ok(wordCount(text) <= 10, `${arenaId}: "${text}" has more than ten words`);
    }
  }
});

test('no pit loudspeaker line uses a banned word or exclamation', () => {
  for (const [arenaId, room] of Object.entries(PIT_LOUDSPEAKER)) {
    for (const text of room.lines) {
      assert.ok(!BANNED.test(text), `${arenaId}: "${text}" matches the banned pattern`);
    }
  }
});

test('no pit loudspeaker line contains a four-letter caps word', () => {
  for (const [arenaId, room] of Object.entries(PIT_LOUDSPEAKER)) {
    for (const text of room.lines) {
      assert.ok(!CAPS_WORD.test(text), `${arenaId}: "${text}" contains a caps word`);
    }
  }
});

test('no line repeats within a room', () => {
  for (const [arenaId, room] of Object.entries(PIT_LOUDSPEAKER)) {
    const seen = new Set();
    for (const text of room.lines) {
      const key = normalized(text);
      assert.ok(!seen.has(key), `${arenaId}: "${text}" repeats within the list`);
      seen.add(key);
    }
  }
});

test('no string is equal across rooms', () => {
  const seen = new Map();
  for (const [arenaId, room] of Object.entries(PIT_LOUDSPEAKER)) {
    for (const text of room.lines) {
      assert.ok(!seen.has(text), `"${text}" appears in both ${seen.get(text)} and ${arenaId}`);
      seen.set(text, arenaId);
    }
  }
});

test('pitPaLineAt prefixes the helios line and walks all 36 without repeat', () => {
  assert.ok(pitPaLineAt('helios_core', 0).text.startsWith('PA · '));
  const texts = new Set();
  for (let k = 0; k <= 35; k++) texts.add(pitPaLineAt('helios_core', k).text);
  assert.equal(texts.size, 36);
});

test('pitPaLineAt returns null for an unknown arena', () => {
  assert.equal(pitPaLineAt('nowhere', 0), null);
});

test('both non-null pit PA cues are station life recipes', () => {
  const cues = Object.values(PIT_LOUDSPEAKER).map((room) => room.cue).filter(Boolean);
  assert.equal(cues.length, 2);
  for (const cue of cues) {
    assert.ok(
      STATION_LIFE_AUDIO_RECIPES.some((r) => r.id === cue.id),
      `cue ${cue.id} is not in STATION_LIFE_AUDIO_RECIPES`,
    );
  }
});
