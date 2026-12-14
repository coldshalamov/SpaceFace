// The venue strip reads both result shapes: the orbital gallery's
// { reason, score: { total } } and the kinetic league's resultView, whose
// score is the goal count as a number and which carries no reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { venueResultText } from '../src/ui/physicsVenues.js';

test('a league win reads the goal count as points with no empty segments', () => {
  assert.equal(venueResultText({ result: { won: true, score: 2 } }), 'Challenge complete · 2 points');
});

test('a league loss still reads zero points', () => {
  assert.equal(venueResultText({ result: { won: false, score: 0 } }), 'Try again · 0 points');
});

test('a gallery result keeps reason before the score total', () => {
  assert.equal(venueResultText({ result: { won: true, reason: 'x', score: { total: 5 } } }),
    'Challenge complete · x · 5 points');
});
