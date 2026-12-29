import test from 'node:test';
import assert from 'node:assert/strict';
import { flattenEventPayload } from '../src/sim/runtime/simEventBridge.js';

// The wire copy of a record is its own enumerable string keys, in their order, and nothing else.
test('a flattened record keeps the key order and drops hidden and symbol keys', () => {
  const source = { z: 1, a: undefined, 2: 'two', nan: NaN, inf: -Infinity, zero: -0, list: [3, { y: 4 }] };
  Object.defineProperty(source, 'witness', { value: 9, enumerable: false });
  source[Symbol('private')] = 5;
  Object.setPrototypeOf(source, null);
  const flat = flattenEventPayload(source);
  assert.deepEqual(Reflect.ownKeys(flat), ['2', 'z', 'a', 'nan', 'inf', 'zero', 'list']);
  assert.deepEqual(flat, { 2: 'two', z: 1, a: undefined, nan: 0, inf: 0, zero: -0, list: [3, { y: 4 }] });
  assert.notEqual(flat.list[1], source.list[1]);
});

test('a record that cannot cross names the first field that stops it', () => {
  const hits = { depth: 0, typed: 0, path: null, ctor: null };
  const flat = flattenEventPayload({ ok: 1, bag: { fn() {}, map: new Map() } }, 0, hits);
  assert.equal(typeof flat, 'symbol');
  assert.deepEqual(hits, { depth: 0, typed: 1, path: 'bag.fn', ctor: 'typeof:function' });
});
