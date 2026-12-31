import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryResult } from './helpers/swarmDelivery.mjs';

test('the Delivery pilot distinguishes a grab, a cut, a safe exit and a single paid clear', () => {
  const paid = { seats: [{}], catches: [{ seated: true }], cuts: [{}], carried: 1,
    phase: 'cleanup', alive: true, credited: 1, bonuses: [{ line: 'Returned the parcel unopened.', credits: 60 }] };
  assert.equal(deliveryResult(paid), null);
  for (const [change, expected] of [
    [{ seats: [] }, 'no riders seen'],
    [{ catches: [{ seated: false }] }, 'no occupied box caught'],
    [{ cuts: [] }, 'box stayed on train'],
    [{ carried: 0 }, 'rider did not leave on the box'],
    [{ phase: 'active' }, 'round not cleared'],
    [{ alive: false }, 'round not cleared'],
    [{ credited: 0 }, 'missing carry credit'],
    [{ bonuses: [] }, 'missing or incorrect payment'],
    [{ bonuses: [...paid.bonuses, ...paid.bonuses] }, 'missing or incorrect payment'],
    [{ bonuses: [{ ...paid.bonuses[0], credits: 59 }] }, 'missing or incorrect payment'],
  ]) assert.equal(deliveryResult({ ...paid, ...change }), expected);
});
