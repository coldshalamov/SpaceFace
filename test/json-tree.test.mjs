import test from 'node:test';
import assert from 'node:assert/strict';
import { copyJsonTree, copyRecordValue } from '../src/core/jsonTree.js';

test('save trees preserve JSON bytes, detach aliases and handle non-data input', () => {
  const nested = { x: -0, y: NaN, dropped: undefined, name: '⚙' };
  const source = { nested, list: [nested, , undefined, Infinity] };
  const copy = copyJsonTree(source);
  assert.deepEqual(copy, JSON.parse(JSON.stringify(source)));
  copy.nested.x = 2;
  assert.equal(copy.list[0].x, 0);
  assert.equal(source.nested.x, -0);
  const unusual = { ...JSON.parse('{"__proto__":{"live":1}}'), when: new Date(0) };
  assert.deepEqual(copyJsonTree(unusual), JSON.parse(JSON.stringify(unusual)));
  assert.equal(copyJsonTree(unusual).live, undefined);
  source.loop = source;
  assert.throws(() => copyJsonTree(source), TypeError);
  assert.equal(copyRecordValue(source), null);
});
