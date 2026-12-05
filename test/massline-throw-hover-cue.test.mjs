import test from 'node:test';
import assert from 'node:assert/strict';
import { masslineThrowAimTargetId } from '../src/ui/worldObjectInteraction.js';

test('the hover card can tell which body owns the armed throw cue', () => {
  assert.equal(masslineThrowAimTargetId(null), null);
  assert.equal(masslineThrowAimTargetId({ massline2: { throw: { armed: false, aimTargetId: 'rock' } } }), null);
  assert.equal(masslineThrowAimTargetId({ massline2: { throw: { armed: true, aimTargetId: 'derelict' } } }), 'derelict');
  assert.equal(masslineThrowAimTargetId({ massline2: { throw: { armed: true, releaseTarget: { targetId: 'point-target', stable: false } } } }), 'point-target');
  assert.equal(masslineThrowAimTargetId({ massline2: { throw: { armed: true, releaseTarget: { targetId: 'stale', stable: true } } } }), null);
});
