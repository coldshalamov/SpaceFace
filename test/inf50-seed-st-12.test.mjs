// SEED-ST-12: the first wanted mark is named once. Later heat stays quiet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGameState } from '../src/core/gameState.js';
import { noteFirstWantedMark } from '../src/ui/hudAttention.js';

const HUD_SRC = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');

test('seed 4242 names the first wanted mark once, including how it clears', () => {
  const state = createGameState(4242);
  assert.equal(state.meta.seed, 4242);
  const line = noteFirstWantedMark(state, true);
  // 24fc4c1adc rewrote the first-use lines in the shorter voice; same facts, new words.
  assert.match(line, /Wanted\./);
  assert.match(line, /clear of the search/);
  assert.match(line, /blows over/);
  assert.doesNotMatch(line, /surrender/i);
  assert.equal(state.player.hints.firstWanted, true);
  assert.equal(noteFirstWantedMark(state, true), '');
});

test('heat below the mark, a repeat rise, and hints off do not spend a second line', () => {
  const below = createGameState(4242);
  assert.equal(noteFirstWantedMark(below, false), '');
  assert.notEqual(below.player.hints.firstWanted, true);

  const quiet = createGameState(4242);
  quiet.settings.gameplay.tutorialHints = false;
  assert.equal(noteFirstWantedMark(quiet, true), '');
  assert.notEqual(quiet.player.hints.firstWanted, true);

  const heat = HUD_SRC.slice(HUD_SRC.indexOf('function syncWantedAlert'), HUD_SRC.indexOf("on('heat:changed'"));
  assert.match(heat, /v >= 0\.15/);
  assert.equal(heat.match(/noteFirstWantedMark\(state, true\)/g)?.length, 1,
    'only the rising edge teaches the first wanted mark');
  assert.doesNotMatch(heat, /surrender/i);
});
