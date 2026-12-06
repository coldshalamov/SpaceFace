import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import {
  canonicalStateHash,
  cloneObservatoryValue,
  sampleAppliedInput,
  stableObservatoryStringify,
} from '../src/observability/sessionSamplers.js';

function stateAt(tick = 0) {
  const state = createGameState(47001);
  state.mode = 'flight';
  state.tick = tick;
  state.simTime = tick / 60;
  state.world.currentSectorId = 'sector_helios_prime';
  state.input.actions = {
    brake: false,
    cruise: true,
    tetherFire: false,
    tetherCut: false,
    reelDelta: -0.25,
    chargeThrow: false,
    chargeDetonate: true,
    scanPulse: false,
    autopursuit: true,
    deployBeacon: false,
    futureActionField: 'retained',
  };
  return state;
}

test('pure samplers clone every present input/action field without mutation or aliasing', () => {
  const state = stateAt(7);
  const before = stableObservatoryStringify(state.input);
  const sample = sampleAppliedInput(state);
  assert.equal(sample.tick, 7);
  assert.equal(sample.input.actions.futureActionField, 'retained');
  assert.deepEqual(Object.keys(sample.input.actions), Object.keys(state.input.actions).sort());
  sample.input.actions.futureActionField = 'mutated-copy';
  sample.input.aimWorld.x = 999;
  assert.equal(state.input.actions.futureActionField, 'retained');
  assert.notEqual(state.input.aimWorld.x, 999);
  assert.equal(stableObservatoryStringify(state.input), before);
  assert.equal(canonicalStateHash(state), canonicalStateHash(state));
  assert.deepEqual(cloneObservatoryValue(new Map([['b', 2], ['a', 1]])), { a: 1, b: 2 });
});

test('observatory value copies honor maxArray for keyed Maps and Sets', () => {
  assert.deepEqual(cloneObservatoryValue(new Map([['c', 3], ['a', 1], ['b', 2]]), { maxArray: 2 }),
    { a: 1, b: 2 }, 'keyed maps keep deterministic order and bound returned fields');
  const setCopy = cloneObservatoryValue(new Set(['c', 'a', 'b']), { maxArray: 2 });
  assert.deepEqual(setCopy, ['a', 'b'], 'sets keep deterministic order and bound returned entries');
});
