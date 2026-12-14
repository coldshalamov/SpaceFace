import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';

test('Access updates Contrast, Reduced motion and Captions in place in both directions', (t) => {
  const dom = installDom();
  t.after(() => {
    settingsScreen.dispose();
    dom.restore();
  });
  const state = createGameState(16502);
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  settingsScreen.mount(root, { state, bus: createBus(), registry: { get: () => null }, helpers: {} });
  root.querySelector('#sf-settings-tab-access').click();

  const bead = (label) => root.querySelectorAll('.orr-set-check')
    .find((row) => row.querySelector('.orr-set-check__label').textContent === label)
    .querySelector('.orr-set-check__state');
  const toggle = (row, on) => root.querySelector(`[data-sf-row="${row}"]`)
    .querySelectorAll('button').find((b) => b.dataset.action === (on ? 'on' : 'off')).click();
  const motion = root.querySelector('[data-sf-row="motion-effects"] select');
  const checks = [
    ['Contrast', 'highContrast', (on) => toggle('high-contrast', on)],
    ['Reduced motion', 'motionPreference', (on) => {
      motion.value = on ? 'reduce' : 'full';
      dispatch(motion, 'change');
    }],
    ['Captions', 'captions', (on) => toggle('gameplay-captions', on)],
  ];
  for (const [label, key, change] of checks) {
    const original = bead(label);
    assert.equal(original.textContent, 'off', label);
    for (const on of [true, false]) {
      change(on);
      const expected = on ? 'ready' : 'off';
      const value = key === 'motionPreference' ? (on ? 'reduce' : 'full') : on;
      assert.equal(state.settings.accessibility[key], value, label);
      assert.equal(bead(label), original, label + ' stays mounted');
      assert.equal(original.textContent, expected, label);
      assert.equal(original.dataset.state, expected, label);
    }
  }
});
