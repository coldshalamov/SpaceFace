// Every WANTED gate reads the heat system's one constant (job waste-wanted-threshold-one).
// The law ladder's intercept gate and the UI wanted temperature must agree with heat.THRESHOLD,
// including exactly at the boundary: >= is wanted, just below is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THRESHOLD } from '../src/systems/heat.js';
import {
  LAW_RESPONSE_INTERCEPT_HEAT,
  LAW_RESPONSE_TIER,
  lawResponseTierFor,
} from '../src/law/authorityResponse.js';
import { deriveTemperature } from '../src/ui/kit/temperature.js';

const JUST_BELOW = THRESHOLD - 1e-6;

test('law intercept gate is the heat WANTED threshold', () => {
  assert.equal(LAW_RESPONSE_INTERCEPT_HEAT, THRESHOLD);
  assert.equal(lawResponseTierFor(THRESHOLD), LAW_RESPONSE_TIER.INTERCEPT);
  assert.notEqual(lawResponseTierFor(JUST_BELOW), LAW_RESPONSE_TIER.INTERCEPT);
});

test('UI wanted temperature is the heat WANTED threshold', () => {
  assert.equal(deriveTemperature({ player: { heat: THRESHOLD } }, 'flight'), 'wanted');
  assert.notEqual(deriveTemperature({ player: { heat: JUST_BELOW } }, 'flight'), 'wanted');
});
