import assert from 'node:assert/strict';
import test from 'node:test';
import { getAuthoritativeUpdateOrder } from '../src/runtime/authoritativeSystemManifest.js';
import { ORDER_CONSTRAINT, validateSystemOrder } from '../src/sim/schedule.js';

test('production publishes each handoff before consumption, from input through save', () => {
  const ids = getAuthoritativeUpdateOrder('production');
  assert.deepEqual(validateSystemOrder(ids), []);
  for (const [producer, consumer, handoff] of ORDER_CONSTRAINT) {
    const wrong = ids.slice();
    const a = ids.indexOf(producer), b = ids.indexOf(consumer);
    [wrong[a], wrong[b]] = [wrong[b], wrong[a]];
    const message = producer + ' before ' + consumer + ' for ' + handoff;
    assert.ok(validateSystemOrder(wrong).includes(message), message);
  }
});
