import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FREIGHT_NAMES,
  FREIGHT_SAYINGS,
  fillFreightLine,
  freightNameFor,
  pickFreightSaying,
} from '../src/data/freightTalk.js';

const MOMENTS = [
  'first', 'joined', 'five', 'wall', 'press', 'maw',
  'held', 'breath', 'letGo', 'shaken', 'boss', 'ball',
];

const BANNED_WORDS = /\b(wave|demo|level|arena)\b/i;

function allLines() {
  const lines = [];
  for (const entries of Object.values(FREIGHT_SAYINGS)) {
    for (const entry of entries) {
      if (Array.isArray(entry)) lines.push(entry[0], entry[1]);
      else lines.push(entry);
    }
  }
  return lines;
}

function wordCount(line) {
  return line.replaceAll('{them}', 'Dez').split(/\s+/).filter(Boolean).length;
}

function fits(entry, aboard) {
  if (aboard >= 2) return true;
  if (Array.isArray(entry)) return false;
  return !entry.includes('{them}');
}

function drain(moment, aboard, seed = 7) {
  const used = new Set();
  const got = [];
  for (let guard = 0; guard < 64; guard += 1) {
    const pick = pickFreightSaying({ seed, moment, used, aboard });
    if (pick === null) return { got, used };
    assert.ok(!used.has(pick.id), `${moment}: ${pick.id} came back twice`);
    used.add(pick.id);
    got.push(pick);
  }
  assert.fail(`${moment}: drain never reached null`);
}

test('sixty different names, frozen', () => {
  assert.equal(FREIGHT_NAMES.length, 60);
  assert.equal(new Set(FREIGHT_NAMES).size, 60);
  assert.ok(Object.isFrozen(FREIGHT_NAMES));
});

test('sayings table: moments, counts, frozen', () => {
  assert.deepEqual(Object.keys(FREIGHT_SAYINGS).sort(), [...MOMENTS].sort());
  let total = 0;
  for (const moment of MOMENTS) {
    const entries = FREIGHT_SAYINGS[moment];
    assert.ok(entries.length >= 6, `${moment} has ${entries.length} sayings`);
    assert.ok(Object.isFrozen(entries), moment);
    total += entries.length;
    for (const entry of entries) {
      if (Array.isArray(entry)) {
        assert.equal(entry.length, 2, moment);
        assert.ok(Object.isFrozen(entry), moment);
      } else {
        assert.equal(typeof entry, 'string', moment);
      }
    }
  }
  assert.equal(total, 98);
  assert.ok(Object.isFrozen(FREIGHT_SAYINGS));
});

test('every spoken line is short, plain and said once', () => {
  const seen = new Set();
  for (const line of allLines()) {
    assert.ok(wordCount(line) <= 7, `over seven words: ${line}`);
    assert.ok(!line.includes('!'), `exclamation mark: ${line}`);
    assert.ok(!BANNED_WORDS.test(line), `banned word: ${line}`);
    assert.ok(!seen.has(line), `line said twice: ${line}`);
    seen.add(line);
  }
});

test('five hundred names for one seed: no repeat inside a block of sixty', () => {
  const seed = 424242;
  const names = [];
  for (let n = 1; n <= 500; n += 1) names.push(freightNameFor(seed, n));
  const pool = new Set(FREIGHT_NAMES);
  for (let at = 0; at < names.length; at += 60) {
    const block = names.slice(at, at + 60);
    assert.equal(new Set(block).size, block.length, `repeat in block at ${at}`);
    for (const name of block) assert.ok(pool.has(name), `unknown name: ${name}`);
  }
});

test('name fallbacks and determinism', () => {
  assert.equal(freightNameFor('nope', 'nope'), freightNameFor(0, 1));
  assert.equal(freightNameFor(undefined, undefined), freightNameFor(0, 1));
  assert.equal(freightNameFor(NaN, NaN), freightNameFor(0, 1));
  assert.equal(freightNameFor(9, 3), freightNameFor(9, 3));
  assert.ok(FREIGHT_NAMES.includes(freightNameFor(9, 3)));
});

test('asking again with a growing used set returns every fitting entry once, then null', () => {
  for (const moment of MOMENTS) {
    const { got } = drain(moment, 2);
    const expected = FREIGHT_SAYINGS[moment].length;
    assert.equal(got.length, expected, `${moment} aboard 2`);
    const ids = new Set(got.map((g) => g.id));
    assert.equal(ids.size, expected, moment);
    for (const pick of got) {
      assert.ok(pick.id.startsWith(`${moment}:`), pick.id);
      assert.ok(pick.lines.length === 1 || pick.lines.length === 2, pick.id);
    }
  }
});

test('with aboard 1 no pair and no {them} ever comes back', () => {
  for (const moment of MOMENTS) {
    const { got } = drain(moment, 1);
    const expected = FREIGHT_SAYINGS[moment].filter((e) => fits(e, 1)).length;
    assert.equal(got.length, expected, `${moment} aboard 1`);
    for (const pick of got) {
      assert.equal(pick.lines.length, 1, `${moment}: pair with aboard 1`);
      assert.ok(!pick.lines[0].includes('{them}'), `${moment}: {them} with aboard 1`);
    }
  }
});

test('aboard 0 behaves like aboard 1; unknown moment is null', () => {
  const zero = drain('joined', 0);
  const one = drain('joined', 1);
  assert.equal(zero.got.length, one.got.length);
  assert.equal(pickFreightSaying({ seed: 1, moment: 'nope', used: new Set(), aboard: 3 }), null);
  assert.equal(pickFreightSaying({ seed: 1, moment: undefined, used: new Set(), aboard: 3 }), null);
  assert.equal(pickFreightSaying({ seed: 1, moment: 'constructor', used: new Set(), aboard: 1 }), null);
  assert.equal(pickFreightSaying({ seed: 1, moment: 'constructor', used: new Set(), aboard: 2 }), null);
  assert.equal(pickFreightSaying({ seed: 1, moment: 'hasOwnProperty', used: new Set(), aboard: 1 }), null);
  assert.equal(pickFreightSaying({ seed: 1, moment: 'hasOwnProperty', used: new Set(), aboard: 2 }), null);
});

test('picking does not write to used, and the same seed gives the same answers', () => {
  const used = new Set();
  const a = pickFreightSaying({ seed: 5, moment: 'joined', used, aboard: 2 });
  assert.equal(used.size, 0);
  const b = pickFreightSaying({ seed: 5, moment: 'joined', used: new Set(), aboard: 2 });
  assert.deepEqual(a, b);
  // A used id is skipped on the next pick.
  used.add(a.id);
  const c = pickFreightSaying({ seed: 5, moment: 'joined', used, aboard: 2 });
  assert.notEqual(c.id, a.id);
});

test('fillFreightLine replaces every {them}', () => {
  assert.equal(fillFreightLine('Hi, {them}.', 'Dez'), 'Hi, Dez.');
  assert.equal(fillFreightLine('{them} and {them}', 'Marge'), 'Marge and Marge');
  assert.equal(fillFreightLine('Budge up.', 'Dez'), 'Budge up.');
});
