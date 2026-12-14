// The venue strip reads both result shapes: the orbital gallery's
// { reason, score: { total } } and the kinetic league's resultView, whose
// score is the goal count as a number and which carries no reason. The league
// counts goals; the gallery counts points (WONKY-3 item 10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { venueResultText } from '../src/ui/physicsVenues.js';

test('a league win reads the goal count as goals with no empty segments', () => {
  assert.equal(venueResultText({ kind: 'league', result: { won: true, score: 2 } }), 'Event complete · 2 goals');
  assert.equal(venueResultText({ kind: 'league', result: { won: true, score: 1 } }), 'Event complete · 1 goal');
});

test('a league loss still reads zero goals', () => {
  assert.equal(venueResultText({ kind: 'league', result: { won: false, score: 0 } }), 'Try again · 0 goals');
});

test('a league progress strip counts goals and says when the event is complete', () => {
  assert.equal(venueResultText({ kind: 'league', phase: 'finished', progress: { won: true, score: 3 } }),
    'Event complete · 3 goals');
  assert.equal(venueResultText({ kind: 'league', phase: 'finished', progress: { won: false, score: 0 } }),
    'Try again · 0 goals');
});

test('a gallery result keeps reason before the score total', () => {
  assert.equal(venueResultText({ kind: 'gallery', result: { won: true, reason: 'x', score: { total: 5 } } }),
    'Challenge complete · x · 5 points');
});
