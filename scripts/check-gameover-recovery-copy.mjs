#!/usr/bin/env node
// Mounts the ship-loss screen and reads what the pilot is told and where the keyboard lands.
import assert from 'node:assert/strict';
import { installDom } from '../test/helpers/mini-dom.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { gameOverScreen } from '../src/ui/screens/gameOver.js';

const dom = installDom();
const label = (key) => key.getAttribute('aria-label') || key.textContent;

function open(difficulty) {
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  const state = createGameState(4242);
  state.settings.gameplay.difficulty = difficulty;
  const ctx = { state, bus: createBus(), registry: { get: () => null }, screenManager: { popScreen() {}, pushScreen() {} } };
  const screen = Object.assign(Object.create(gameOverScreen), {});
  screen.mount(root, ctx);
  screen.onShow(ctx);
  const keys = root.querySelectorAll('button').filter((key) => !key.hidden);
  return { text: root.textContent, keys, focused: dom.document.activeElement };
}

const ironman = open('ironman');
assert.match(ironman.text, /Run over/, 'an Ironman loss says the run is over');
assert.match(ironman.text, /Ironman\. Save sealed\./, 'an Ironman loss says why there is no way back');
assert.match(ironman.focused?.textContent || '', /new game/i, 'an Ironman loss lands on New Game');

const standard = open('standard');
assert.match(standard.text, /Ship lost/, 'an ordinary loss is a lost ship, not a finished run');
assert.doesNotMatch(standard.text, /Save sealed/, 'an ordinary loss never claims the save is sealed');
assert.match(standard.focused?.textContent || '', /load/i, 'with no dock to return to, the default key loads a save');

for (const screen of [ironman, standard]) {
  assert.ok(screen.keys.some((key) => label(key) === 'Return to title screen to continue or load another save'),
    'the way back to the title says what waits there');
}

dom.restore();
console.log('Game Over recovery copy checks OK');
