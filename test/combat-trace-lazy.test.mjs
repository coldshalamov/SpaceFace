// The combat trace stores raw events when the digest is off and canonicalises at the readers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendCombatTrace, readCombatTrace, canonicalize, setCombatTraceDigestEnabled } from '../src/combat/trace.js';

function withDigest(enabled, fn) {
  const previous = setCombatTraceDigestEnabled(enabled);
  try { return fn(); } finally { setCombatTraceDigestEnabled(previous); }
}

function fight(combat) {
  for (let i = 0; i < 40; i++) {
    appendCombatTrace(combat, i, 'damage.routed', {
      z: 1, targetId: i % 5, amount: 0.1234567891 * i, gone: undefined, neg: -0,
      nested: { b: 2.00000049, a: [1.23456789, undefined, { y: 1, x: Infinity }] },
      tags: new Set(['b', 'a']), by: new Map([['k2', 1.11111111], ['k1', 2]]),
    });
  }
}

test('lazy read equals eager read and the lean digest, for floats, undefined, Map and Set', () => {
  const lazy = {}; const eager = {};
  withDigest(false, () => fight(lazy));
  withDigest(true, () => fight(eager));
  const strip = (r) => r.events.map(({ digest: _d, ...e }) => e);
  const a = withDigest(false, () => readCombatTrace(lazy));
  const b = withDigest(false, () => readCombatTrace(eager));
  assert.deepEqual(strip(a), strip(b));
  assert.equal(JSON.stringify(strip(a)), JSON.stringify(strip(b)));
  assert.equal(a.digest, b.digest);
});

test('the lean path does not canonicalise on append', () => {
  withDigest(false, () => {
    const combat = {};
    const e = appendCombatTrace(combat, 1, 'x', { v: 0.12345678912 });
    assert.equal(e.v, 0.12345678912);
    assert.equal(readCombatTrace(combat).events[0].v, 0.123457);
  });
});

test('capacity 4096: ring keeps the newest events and counts drops', () => {
  withDigest(false, () => {
    const combat = {};
    for (let i = 0; i < 5000; i++) appendCombatTrace(combat, i, 'k', { i });
    assert.equal(combat.trace.events.length, 4096);
    assert.equal(combat.trace.dropped, 904);
    assert.equal(combat.trace.events[0].seq, 905);
    assert.equal(canonicalize(combat.trace.events[4095]).i, 4999);
    const events = combat.trace.events;
    combat.trace.capacity = 2;
    appendCombatTrace(combat, 5000, 'k');
    assert.deepEqual(events.map(e => e.seq), [5000, 5001]);
    appendCombatTrace(combat, 5001, 'k');
    assert.equal(combat.trace.events, events);
    assert.deepEqual(events.map(e => e.seq), [5001, 5002]);
    assert.equal(combat.trace.dropped, 5000);
  });
});
