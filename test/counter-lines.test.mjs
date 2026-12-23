import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTER_LINES } from '../src/data/counterLines.js';

const BANNED = /\b(thanks?|congratulations|successfully|select|mission complete|line|lines|massline|tether|waves?|arena|level|credits)\b|!/i;

function wordCount(line) {
  const filled = line.replaceAll('{item}', 'Hull wash').replaceAll('{short}', '40');
  return filled.trim().split(/\s+/).length;
}

function allLines() {
  const out = [];
  for (const [face, kinds] of Object.entries(COUNTER_LINES)) {
    for (const [kind, lines] of Object.entries(kinds)) {
      for (const line of lines) out.push({ face, kind, line });
    }
  }
  return out;
}

test('counter lines: total is 40 with brief counts per face and kind', () => {
  assert.deepEqual(Object.keys(COUNTER_LINES), ['concourse', 'smelter', 'plateshop', 'claim']);
  const expected = {
    concourse: { sale: 8, refusal: 2, short: 2 },
    smelter: { sale: 6, refusal: 2, short: 2 },
    plateshop: { sale: 6, refusal: 2, short: 2 },
    claim: { sale: 4, refusal: 2, short: 2 },
  };
  let total = 0;
  for (const [face, kinds] of Object.entries(expected)) {
    for (const [kind, count] of Object.entries(kinds)) {
      assert.equal(COUNTER_LINES[face][kind].length, count, `${face}.${kind} count`);
      total += COUNTER_LINES[face][kind].length;
    }
  }
  assert.equal(total, 40);
  assert.equal(allLines().length, 40);
});

test('counter lines: every structure is frozen', () => {
  assert.ok(Object.isFrozen(COUNTER_LINES), 'COUNTER_LINES frozen');
  for (const [face, kinds] of Object.entries(COUNTER_LINES)) {
    assert.ok(Object.isFrozen(kinds), `${face} frozen`);
    for (const [kind, lines] of Object.entries(kinds)) {
      assert.ok(Object.isFrozen(lines), `${face}.${kind} frozen`);
    }
  }
});

test('counter lines: sale lines are at most 32 characters with no {', () => {
  for (const { face, kind, line } of allLines()) {
    if (kind !== 'sale') continue;
    assert.ok(line.length <= 32, `${face}.sale ${JSON.stringify(line)} is ${line.length} characters`);
    assert.ok(!line.includes('{'), `${face}.sale ${JSON.stringify(line)} contains {`);
  }
});

test('counter lines: refusal lines are at most 10 words when filled', () => {
  for (const { face, kind, line } of allLines()) {
    if (kind !== 'refusal') continue;
    assert.ok(wordCount(line) <= 10, `${face}.refusal ${JSON.stringify(line)} is ${wordCount(line)} words`);
  }
});

test('counter lines: short lines contain {short} and are at most 10 words when filled', () => {
  for (const { face, kind, line } of allLines()) {
    if (kind !== 'short') continue;
    assert.ok(line.includes('{short}'), `${face}.short ${JSON.stringify(line)} lacks {short}`);
    assert.ok(wordCount(line) <= 10, `${face}.short ${JSON.stringify(line)} is ${wordCount(line)} words`);
  }
});

test('counter lines: no line matches the banned pattern', () => {
  for (const { face, kind, line } of allLines()) {
    assert.ok(!BANNED.test(line), `${face}.${kind} ${JSON.stringify(line)} matches banned pattern`);
  }
});

test('counter lines: no string repeats across the file', () => {
  const lines = allLines().map(({ line }) => line);
  assert.equal(new Set(lines).size, lines.length);
});
