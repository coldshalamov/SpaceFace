import assert from 'node:assert/strict';
import test from 'node:test';
import { FieldScratchIndex } from '../src/core/fields/fieldScratchIndex.js';

function rows(index) {
  if (index == null) return index;
  const result = [];
  for (const key of index.keys()) result.push([key, index.get(key)]);
  return result;
}

function equalState(reference, candidate, keys) {
  assert.equal(candidate.size, reference.size);
  assert.deepEqual(rows(candidate), rows(reference));
  const referenceKeys = Array.from(reference.keys());
  const candidateKeys = Array.from(candidate.keys());
  assert.equal(candidateKeys.length, referenceKeys.length);
  for (let index = 0; index < referenceKeys.length; index++) {
    assert.strictEqual(candidateKeys[index], referenceKeys[index]);
  }
  for (const key of keys) {
    assert.equal(candidate.has(key), reference.has(key));
    assert.strictEqual(candidate.get(key), reference.get(key));
  }
}

test('private field index preserves 3600 ordered passes, identity and retained values', t => {
  const keys = Array.from({ length: 64 }, (_, index) => ({ id: index >> 1, generation: 0 }));
  const values = Array.from({ length: 64 }, (_, index) => [index]);
  const reference = new Map(), candidate = new FieldScratchIndex();
  let heldValue = null;
  let heldContents = null;
  let previousCapacity = 0;
  const retiredKeys = [];
  const mapSet = Map.prototype.set, weakSet = WeakMap.prototype.set;
  let recording = false, nativeMapWrites = 0, weakMapWrites = 0;
  Map.prototype.set = function (key, value) {
    if (recording) nativeMapWrites++;
    return mapSet.call(this, key, value);
  };
  WeakMap.prototype.set = function (key, value) {
    if (recording) weakMapWrites++;
    return weakSet.call(this, key, value);
  };
  const writeBoth = (key, value) => {
    let referenceResult, candidateResult;
    recording = true;
    try {
      referenceResult = reference.set(key, value);
      candidateResult = candidate.set(key, value);
    } finally { recording = false; }
    assert.strictEqual(referenceResult, reference);
    assert.strictEqual(candidateResult, candidate);
  };
  try {
    for (let tick = 0; tick < 3600; tick++) {
      // Repeated passes also cover large-to-small and completely empty sets.
      reference.clear(); candidate.clear();
      assert.ok(candidate._keys.length >= previousCapacity);
      for (let index = 0; index < candidate._keys.length; index++) {
        assert.equal(candidate._keys[index], null);
        assert.equal(candidate._values[index], undefined);
      }
      if (heldContents) assert.deepEqual(heldValue, heldContents, 'clear does not rewrite pooled values');
      const count = tick % 97 === 0 ? 0 : (tick * 17) % 65;
      if (tick % 113 === 0) {
        const slot = tick % keys.length;
        retiredKeys.push(keys[slot]);
        keys[slot] = { id: keys[slot].id, generation: keys[slot].generation + 1 };
      }
      for (let ordinal = 0; ordinal < count; ordinal++) {
        const slot = (ordinal * 13 + tick) % keys.length;
        const key = keys[slot];
        const value = ordinal % 11 === 0 ? undefined : ordinal % 7 === 0 ? null : values[slot];
        writeBoth(key, value);
        if (ordinal % 5 === 0) {
          writeBoth(key, values[slot]);
        }
      }
      equalState(reference, candidate, keys);
      for (const key of retiredKeys) {
        assert.equal(candidate.has(key), false);
        assert.equal(candidate.get(key), undefined);
      }
      assert.equal(candidate.has(null), false);
      assert.equal(candidate.has(undefined), false);
      assert.equal(candidate.get(null), undefined);
      assert.equal(candidate.get(undefined), undefined);
      const first = reference.keys().next();
      heldValue = first.done ? null : reference.get(first.value);
      if (Array.isArray(heldValue)) {
        heldValue.push(tick);
        assert.strictEqual(candidate.get(first.value), heldValue);
        heldValue.length = 1;
      }
      heldContents = Array.isArray(heldValue) ? heldValue.slice() : null;
      previousCapacity = candidate._keys.length;
    }
  } finally {
    Map.prototype.set = mapSet;
    WeakMap.prototype.set = weakSet;
  }
  assert.ok(nativeMapWrites > 100_000, 'fixture must include repeated backing-table insertions');
  assert.ok(weakMapWrites < nativeMapWrites / 20, 'retained entity rows remove repeated index insertions');
  t.diagnostic(`Backing-index writes: original Map=${nativeMapWrites}; retained WeakMap=${weakMapWrites}`);
});

test('live cursors preserve append, existing-key updates, clear and permanent completion', () => {
  const a = { id: 1 }, b = { id: 2 }, c = { id: 1 };
  const reference = new Map(), candidate = new FieldScratchIndex();
  reference.set(a, 1); candidate.set(a, 1);
  reference.set(b, 2); candidate.set(b, 2);
  const old = reference.keys(), current = candidate.keys();
  assert.deepEqual(current.next(), old.next());
  reference.set(a, 3); candidate.set(a, 3);
  reference.set(c, undefined); candidate.set(c, undefined);
  assert.deepEqual(current.next(), old.next());
  reference.clear(); candidate.clear();
  reference.set(c, null); candidate.set(c, null);
  reference.set(a, 5); candidate.set(a, 5);
  assert.deepEqual(current.next(), old.next());
  assert.deepEqual(current.next(), old.next());
  assert.deepEqual(current.next(), old.next());
  reference.set(b, 6); candidate.set(b, 6);
  assert.deepEqual(current.next(), old.next(), 'a completed iterator never resumes');
  reference.clear(); candidate.clear();
  reference.set(c, 7); candidate.set(c, 7);
  assert.deepEqual(current.next(), old.next(), 'completion also survives a later clear');
  equalState(reference, candidate, [a, b, c]);
});

test('a cursor created before a clear and generation rollover observes only current entries', () => {
  const a = { id: 1 }, b = { id: 2 };
  const reference = new Map(), candidate = new FieldScratchIndex();
  reference.set(a, ['a']); candidate.set(a, reference.get(a));
  const old = reference.keys(), current = candidate.keys();
  const previousRows = candidate._rows;
  candidate._generation = 0x3fffffff;
  reference.clear(); candidate.clear();
  assert.notStrictEqual(candidate._rows, previousRows);
  assert.equal(candidate._generation, 0);
  reference.set(b, ['b']); candidate.set(b, reference.get(b));
  assert.deepEqual(current.next(), old.next());
  assert.deepEqual(current.next(), old.next());
  assert.equal(candidate.has(a), false);
  equalState(reference, candidate, [a, b]);
});

test('two indexes keep independent generations and release unused slots after a smaller pass', () => {
  const keys = Array.from({ length: 16 }, (_, id) => ({ id }));
  const first = new FieldScratchIndex(), second = new FieldScratchIndex();
  for (const key of keys) { first.set(key, [key.id]); second.set(key, { id: key.id }); }
  const retained = first.get(keys[0]);
  first.clear();
  assert.equal(second.size, 16);
  first.set(keys[15], retained);
  assert.strictEqual(first.get(keys[15]), retained);
  for (let index = 1; index < 16; index++) {
    assert.equal(first._keys[index], null);
    assert.equal(first._values[index], undefined);
  }
  second.clear();
  assert.equal(first.size, 1);
  assert.deepEqual(retained, [0]);
});

function denseWalk(index, visit) {
  const keys = index._keys, values = index._values;
  let cursor = 0, generation = index._generation, rows = index._rows;
  for (;;) {
    if (generation !== index._generation || rows !== index._rows) {
      generation = index._generation;
      rows = index._rows;
      cursor = 0;
    }
    if (cursor >= index._count) break;
    const key = keys[cursor], value = values[cursor++];
    visit(key, value);
  }
}

function mapWalk(index, visit) {
  for (const key of index.keys()) visit(key, index.get(key));
}

test('direct dense traversal matches native Map through live and nested clear callbacks', () => {
  function run(Index, walk, rollover) {
    const index = new Index();
    const a = { id: 1, name: 'a' }, b = { id: 2, name: 'b' };
    const c = { id: 1, name: 'c' }, d = { id: 3, name: 'd' };
    index.set(a, ['a:old']); index.set(b, ['b:old']); index.set(c, ['c:old']);
    const visits = [];
    let appended = false, cleared = false;
    walk(index, (key, value) => {
      visits.push(['outer', key.name, value.slice()]);
      if (key === a && !appended) {
        appended = true;
        index.set(b, ['b:new']);
        index.set(d, ['d:new']);
      }
      if (key === b && !cleared) {
        cleared = true;
        if (rollover) index._generation = 0x3fffffff;
        index.clear();
        index.set(c, ['c:reset']); index.set(a, ['a:reset']);
        walk(index, (nestedKey, nestedValue) => {
          visits.push(['nested', nestedKey.name, nestedValue.slice()]);
          if (nestedKey === c) index.set(d, ['d:nested']);
        });
      }
    });
    return { visits, rows: rows(index).map(([key, value]) => [key.name, value]) };
  }
  const reference = run(Map, mapWalk, false);
  assert.deepEqual(run(FieldScratchIndex, denseWalk, false), reference);
  assert.deepEqual(run(FieldScratchIndex, denseWalk, true), reference);
});
