// INF-078 — the collateral corridor resolver names a protected body in a release's predicted path
// as advice, never a veto: stale predictions, unknown bodies and non-protected traffic never trigger it.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveThrowCollateral,
  THROW_COLLATERAL_PAD,
} from '../src/combat/masslineReleaseGeometry.js';

const CONFIDENT = Object.freeze({
  valid: true, onSolution: true, errorRad: 0, tolRad: 0.1, interceptAngle: 0,
  predicted: Object.freeze({ x: 200, z: 0 }),
});
const PAYLOAD_POS = Object.freeze({ x: 0, z: 0 });

test('the corridor names a protected body in the way', () => {
  const hit = resolveThrowCollateral(CONFIDENT, PAYLOAD_POS, 6,
    [{ x: 100, z: 5, r: 8, label: 'HAULER' }]);
  assert.ok(hit, 'body inside the corridor is named');
  assert.equal(hit.label, 'HAULER', 'the nearest body is named');
  const miss = resolveThrowCollateral(CONFIDENT, PAYLOAD_POS, 6,
    [{ x: 100, z: 60, r: 8, label: 'HAULER' }]);
  assert.equal(miss, null, 'traffic outside the corridor stays silent');
});

test('the nearest of two bodies wins; the pad is a readability tolerance', () => {
  assert.ok(THROW_COLLATERAL_PAD >= 0 && THROW_COLLATERAL_PAD <= 10, 'pad stays small');
  const hit = resolveThrowCollateral(CONFIDENT, PAYLOAD_POS, 6, [
    { x: 150, z: 10, r: 8, label: 'FAR' },
    { x: 60, z: 0, r: 8, label: 'NEAR' },
  ]);
  assert.equal(hit && hit.label, 'NEAR', 'nearest intersection wins');
});

test('uncertainty never triggers certainty', () => {
  const spots = [{ x: 100, z: 0, r: 8, label: 'HAULER' }];
  assert.equal(resolveThrowCollateral({ ...CONFIDENT, degraded: true }, PAYLOAD_POS, 6, spots), null,
    'a degraded prediction names nobody');
  assert.equal(resolveThrowCollateral({ ...CONFIDENT, decisionStale: true }, PAYLOAD_POS, 6, spots), null,
    'a stale prediction names nobody');
  assert.equal(resolveThrowCollateral({ ...CONFIDENT, valid: false }, PAYLOAD_POS, 6, spots), null,
    'an invalid solution names nobody');
  assert.equal(resolveThrowCollateral({ ...CONFIDENT, predicted: null }, PAYLOAD_POS, 6, spots), null,
    'no predicted point means no danger region');
  assert.equal(resolveThrowCollateral(CONFIDENT, null, 6, spots), null,
    'no payload position means no corridor');
  assert.equal(resolveThrowCollateral(CONFIDENT, PAYLOAD_POS, 6,
    [{ x: 100, z: 0, label: 'GHOST' }]), null, 'an unmeasurable spot is skipped');
  assert.equal(resolveThrowCollateral(CONFIDENT, PAYLOAD_POS, 6, []), null, 'empty sky is silent');
});

