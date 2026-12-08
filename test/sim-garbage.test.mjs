import test from 'node:test';
import assert from 'node:assert/strict';
import { idKey } from '../src/core/entityQuery.js';

test('idKey interns each numeric id once and passes strings through', () => {
  assert.equal(idKey(42), '42');
  assert.equal(idKey('ship:7'), 'ship:7');
  assert.equal(idKey(42), idKey(42));
  assert.equal(idKey(null), 'null');
});

test('idKey churn stays bounded over a synthetic fight', () => {
  const gc = globalThis.gc;
  for (let i = 0; i < 20000; i++) idKey(i % 3000);
  if (typeof gc === 'function') gc();
  const before = process.memoryUsage().heapUsed;
  for (let tick = 0; tick < 600; tick++) {
    for (let k = 0; k < 400; k++) idKey((tick * 7 + k) % 3000);
  }
  if (typeof gc === 'function') gc();
  const growth = process.memoryUsage().heapUsed - before;
  assert.ok(growth < 4 * 1024 * 1024, `heap grew ${growth} bytes`);
});
