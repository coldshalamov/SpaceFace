// Throwability is a physical property: any rock or wreck under the anchor mass throws; no content flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isFlungRelease, isThrowArmPayload, isThrowableRock } from '../src/systems/masslineThrow.js';
import { THROW_CREDIT_MIN_SPEED_WU } from '../src/combat/impulseKernel.js';
import { MASSIVE_ANCHOR_MIN_MASS } from '../src/combat/masslineTargetScoring.js';

function stateWith(target) {
  const entities = new Map([[target.id, { alive: true, ...target }]]);
  return { playerId: 1, entities, player: { tether: { active: true, targetId: target.id } } };
}

test('an unflagged rock or wreck under the anchor mass is throwable; an anchor-mass body is not', () => {
  assert.equal(isThrowArmPayload(stateWith({ id: 9, type: 'asteroid', mass: 220, data: {} })), true);
  assert.equal(isThrowArmPayload(stateWith({ id: 9, type: 'wreck', mass: 900 })), true);
  assert.equal(isThrowArmPayload(stateWith({ id: 9, type: 'asteroid', mass: MASSIVE_ANCHOR_MIN_MASS, data: { throwable: true } })), false,
    'a stale throwable flag cannot make a pivot throwable');
  assert.equal(isThrowableRock({ type: 'station', mass: 10 }), false);
  assert.equal(isThrowableRock({ type: 'asteroid', mass: 0 }), false);
});

test('a moving loose prop gets the same throw as a rock, while a slack drop and moving machinery stay quiet', () => {
  const loose = { id: 3, type: 'prop', mass: 20, physicsBody: { dynamic: true },
    data: { masslineTetherable: true }, vel: { x: THROW_CREDIT_MIN_SPEED_WU, z: 0 } };
  for (const change of [null, { mass: MASSIVE_ANCHOR_MIN_MASS },
    { physicsBody: { dynamic: false } }, { data: {} }, { data: { ...loose.data, craneHeld: true } }]) {
    const body = { ...loose, ...change };
    const state = stateWith(body);
    assert.equal(isThrowArmPayload(state), !change);
    assert.equal(isFlungRelease(state, body), !change);
    body.vel = { x: THROW_CREDIT_MIN_SPEED_WU - .01, z: 0 };
    assert.equal(isFlungRelease(state, body), false);
  }
});
