import test from 'node:test';
import assert from 'node:assert/strict';
import { hullStabilityDv } from '../src/data/hullStability.js';
import { resolveHitstunLaw } from '../src/combat/impulseKernel.js';

const hit = (mass, deltaV) => resolveHitstunLaw({
  deltaV, victimCruise: 195, attackerMass: 18, victimMass: mass, stabilityDv: hullStabilityDv({ mass }),
});

test('a knock under the rating is caught; one over it puts the ship right over', () => {
  for (const mass of [16, 36, 60, 150]) {
    const rating = hullStabilityDv({ mass });
    const over = hit(mass, rating * 1.2);
    assert.ok(over.durationS >= 1.2, `${mass} t tumbles for ${over.durationS}`);
    assert.ok(over.flipSpin * over.durationS > Math.PI * 2, `${mass} t turns all the way over`);
  }
  assert.equal(hit(60, hullStabilityDv({ mass: 60 }) * 0.8).durationS, 0, 'a Reaver catches it');
});

test('the same shove bowls the small ones and leaves the big one standing', () => {
  const push = 700; // tonnes x WU/s
  assert.ok(hit(16, push / 16).durationS > 1);
  assert.equal(hit(60, push / 60).durationS, 0);
  assert.equal(hit(150, push / 150).durationS, 0);
});

test('a ship sheet can state its own rating', () => {
  assert.equal(hullStabilityDv({ mass: 16, data: { stabilityDv: 90 } }), 90);
});
