// Pause uses the same list at all widths. The browser resize case lives in ovh-04b-run-pause-menu.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { pauseScreen } from '../src/ui/screens/pause.js';
import { padFocusTarget } from '../src/ui/input.js';
import { installDom } from './helpers/mini-dom.mjs';

function mountPause(t, run) {
  const dom = installDom();
  t.after(() => dom.restore());
  const state = createGameState(4242);
  state.mode = 'paused';
  state.run = run;
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  pauseScreen.mount(root, {
    state, bus: { emit() {}, on: () => () => {} }, registry: { get: () => null },
    screenManager: { pushScreen() {}, popScreen() {} }, helpers: {},
  });
  return [...root.querySelector('.sf-pause-words').querySelectorAll('button')].filter(b => !b.hidden);
}

for (const [mode, run] of [
  ['Adventure', null],
  ['Swarm', { kind: 'survival', ruleset: 'swarm', phase: 'active', seed: 4242, wave: 3, retireToken: 7 }],
]) {
  test(mode + ' D-pad walks the whole pause list in both directions, without a category stop', (t) => {
    const buttons = mountPause(t, run);
    assert.equal(buttons[0].textContent, 'Resume flight');
    assert.equal(buttons[1].textContent, run ? 'Settings' : 'Chart');
    assert.equal(buttons.at(-1).textContent, run ? 'End run' : 'Main Menu');
    for (let i = 1; i < buttons.length; i++) {
      assert.equal(padFocusTarget(buttons, buttons[i - 1], 'down'), buttons[i], 'down to ' + buttons[i].textContent);
      assert.equal(padFocusTarget(buttons, buttons[i], 'up'), buttons[i - 1], 'up to ' + buttons[i - 1].textContent);
    }
  });
}

test('D-pad can leave the list for the flight brief, but never lands on a non-control', (t) => {
  const buttons = mountPause(t, null);
  const link = document.createElement('a');
  const items = [link, ...buttons];
  items.forEach((control, i) => {
    control.getBoundingClientRect = () => ({
      top: i * 40, bottom: i * 40 + 36, left: 0, right: 200, width: 200, height: 36,
    });
  });
  assert.equal(padFocusTarget(items, buttons[0], 'up'), link);
  assert.equal(padFocusTarget(items, buttons.at(-1), 'down'), null);
  link.focus = undefined;
  assert.equal(padFocusTarget(items, buttons[0], 'up'), null);
});
