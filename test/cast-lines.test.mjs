import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAST, CAST_DEED_KEYS, CAST_NOTICE_PRIORITY } from '../src/data/cast/index.js';

const BANNED = /\b(thanks?|congratulations|successfully|select|mission complete|heat|tether|massline|artifact|wave|level|arena)\b/i;
const SHOUTY = /\b[A-Z]{4,}\b/;
const HALE_CONTRACTION = /\b\w+'(s|t|ll|re|ve|d|m)\b/;
const ROUTES = new Set(['bar', 'undock', 'weir-clean', 'weir-held', 'breath']);

function normalize(s) {
  return s.toLowerCase().replace(/[^\w\s]/g, '').trim().replace(/\s+/g, ' ');
}

function wordCount(s) {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

test('deed keys and notice priority are the six deeds in order', () => {
  assert.deepEqual([...CAST_DEED_KEYS], ['relics', 'wanted', 'claims', 'hulls', 'deaths', 'pitBosses']);
  assert.deepEqual([...CAST_NOTICE_PRIORITY], ['relics', 'pitBosses', 'claims', 'hulls', 'wanted', 'deaths']);
});

test('every cast person has six deed lists of twelve clean lines', () => {
  assert.ok(Object.keys(CAST).length >= 1, 'CAST is not empty');
  for (const person of Object.values(CAST)) {
    assert.deepEqual(
      Object.keys(person.notices).sort(),
      [...CAST_DEED_KEYS].sort(),
      `${person.key}: notice keys are exactly the six deeds`,
    );
    assert.ok(Object.isFrozen(person), `${person.key}: person is frozen`);
    assert.ok(Object.isFrozen(person.notices), `${person.key}: notices are frozen`);
    assert.ok(ROUTES.has(person.route), `${person.key}: route ${person.route}`);
    if (person.route === 'bar') {
      assert.equal(typeof person.stationId, 'string', `${person.key}: bar person has a stationId`);
    } else {
      assert.ok(
        typeof person.sender === 'string' && person.sender.length > 0,
        `${person.key}: radio person has a sender`,
      );
    }
    const limit = person.key === 'kiln' ? 8 : 10;
    const seen = new Set();
    for (const deed of CAST_DEED_KEYS) {
      const lines = person.notices[deed];
      assert.ok(Array.isArray(lines), `${person.key}/${deed}: is a list`);
      assert.equal(lines.length, 12, `${person.key}/${deed}: exactly 12 lines`);
      assert.ok(Object.isFrozen(lines), `${person.key}/${deed}: list is frozen`);
      for (const line of lines) {
        assert.equal(typeof line, 'string', `${person.key}/${deed}`);
        assert.ok(wordCount(line) <= limit, `${person.key}/${deed} (${wordCount(line)} words): ${line}`);
        assert.ok(!BANNED.test(line), `${person.key}/${deed}: ${line}`);
        assert.ok(!SHOUTY.test(line), `${person.key}/${deed}: ${line}`);
        if (person.key === 'hale') {
          assert.ok(!HALE_CONTRACTION.test(line), `${person.key}/${deed}: ${line}`);
        }
        const key = normalize(line);
        assert.ok(!seen.has(key), `${person.key}: duplicate line: ${line}`);
        seen.add(key);
      }
    }
  }
});

test('first notices match the cast sheets', () => {
  assert.equal(CAST.kael.notices.relics[0], "You found one. Don't weigh it at a station.");
  assert.equal(CAST.kessler.notices.relics[0], "Scale's fine. Scale's always fine.");
  assert.equal(CAST.helios_dockmaster.notices.claims[0], "That's your rock lit up. Keep it that way.");
});
