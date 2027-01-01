import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryResult } from './helpers/swarmDelivery.mjs';

test('the Delivery pilot distinguishes a grab, a cut, a safe exit and a single paid clear', () => {
  const seat = { box: 8, rider: 17, end: 'swarm_delivery_carried', off: 90, exit: { riderAlive: true } };
  const paid = { seats: [seat], catches: [{ seated: true, target: 8, tick: 20 }],
    cuts: [{ box: 8, rider: 17, tick: 60 }], carried: 1,
    phase: 'cleanup', alive: true, credited: 1, bonuses: [{ line: 'Returned the parcel unopened.', credits: 60 }] };
  assert.equal(deliveryResult(paid), null);
  for (const [change, expected] of [
    [{ seats: [] }, 'no riders seen'],
    [{ catches: [{ seated: false }] }, 'no occupied box caught'],
    [{ cuts: [] }, 'box stayed on train'],
    [{ carried: 0 }, 'rider did not leave on the box'],
    [{ seats: [{ ...seat, rider: 19 }] }, 'no matching rider from catch to exit'],
    [{ seats: [{ ...seat, off: 59 }] }, 'no matching rider from catch to exit'],
    [{ catches: [{ seated: true, target: 9, tick: 20 }] }, 'no matching rider from catch to exit'],
    [{ phase: 'active' }, 'round not cleared'],
    [{ alive: false }, 'round not cleared'],
    [{ credited: 0 }, 'missing carry credit'],
    [{ bonuses: [] }, 'missing or incorrect payment'],
    [{ bonuses: [...paid.bonuses, ...paid.bonuses] }, 'missing or incorrect payment'],
    [{ bonuses: [{ ...paid.bonuses[0], credits: 59 }] }, 'missing or incorrect payment'],
  ]) assert.equal(deliveryResult({ ...paid, ...change }), expected);
});
