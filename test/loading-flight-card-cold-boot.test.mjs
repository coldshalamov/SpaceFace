import test from 'node:test';
import assert from 'node:assert/strict';
import { gamepadGlyphForAction, setGamepadPromptBindings } from '../src/ui/bindings.js';
import { createGameState } from '../src/core/gameState.js';
import { flightCardRows, flightCardTouchRows } from '../src/ui/loadingFlightCard.js';

test('a pad in the hands is taught its own buttons, and a remap follows', () => {
  setGamepadPromptBindings({ fire: ['r1'], massline: ['l1'] });
  assert.deepEqual(flightCardRows(undefined, gamepadGlyphForAction).map(row => row.keys), ['Left stick', 'RB', 'LB']);
  setGamepadPromptBindings(null);
  assert.deepEqual(flightCardRows(undefined, gamepadGlyphForAction).map(row => row.keys), ['Left stick', 'RT', 'LT']);
});

test('the cold boot and the first pilot state teach the same three actions', () => {
  assert.deepEqual(flightCardRows(createGameState(7)), flightCardRows());
  assert.deepEqual(flightCardRows().map(row => row.verb), ['Fly', 'Fire', 'Rope']);
  assert.deepEqual(flightCardTouchRows(), [
    { verb: 'Fly', keys: 'Left stick' },
    { verb: 'Fire', keys: 'Right side' },
    { verb: 'Rope', keys: 'Rope key' },
  ]);
});
