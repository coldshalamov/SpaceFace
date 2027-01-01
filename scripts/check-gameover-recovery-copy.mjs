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
  if (difficulty === 'ironman') {
    // Combat still builds a receipt with a dock quote before checking difficulty.
    state.combat.lastPlayerDefeat = { cause: 'Hull breach', recovery: { stationName: 'Helios Station' } };
  }
  const pushed = [];
  const ctx = { state, bus: createBus(), registry: { get: () => null }, screenManager: { popScreen() {}, pushScreen(id) { pushed.push(id); } } };
  const screen = Object.assign(Object.create(gameOverScreen), {});
  screen.mount(root, ctx);
  screen.onShow(ctx);
  const keys = root.querySelectorAll('button').filter((key) => !key.hidden);
  return { text: root.textContent, keys, focused: dom.document.activeElement, pushed };
}

const ironman = open('ironman');
assert.match(ironman.text, /Run over/, 'an Ironman loss says the run is over');
assert.match(ironman.text, /Ironman\. This run ends here\./);
assert.doesNotMatch(ironman.text, /Save sealed|Load earlier save/, 'death ends the run without claiming anything about stored files');
assert.match(ironman.focused?.textContent || '', /new game/i, 'an Ironman loss lands on New Game');
assert.ok(!ironman.keys.some(key => /Return to dock|Try again/i.test(key.textContent)), 'no respawn option');
const browse = ironman.keys.find(key => key.textContent === 'Browse saves');
assert.ok(browse && !browse.parentNode.hidden, 'the save browser remains available for other adventures');
assert.doesNotMatch(label(browse), /earlier|latest/i, 'no undo hint for a screen reader');
browse.click();
assert.deepEqual(ironman.pushed, ['saveLoad']);

const standard = open('standard');
assert.match(standard.text, /Ship lost/, 'an ordinary loss is a lost ship, not a finished run');
assert.doesNotMatch(standard.text, /Save sealed/, 'an ordinary loss never claims the save is sealed');
assert.match(standard.focused?.textContent || '', /load/i, 'with no dock to return to, the default key loads a save');

for (const screen of [ironman, standard]) {
  assert.ok(screen.keys.some((key) => label(key) === 'Main Menu'), 'leaving for the title is distinct from browsing saves');
}

dom.restore();
console.log('Game Over recovery copy checks OK');
