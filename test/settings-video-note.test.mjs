import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  applyFirstRunGraphicsPreset,
  bootstrapProfileSettingsBeforeRegistry,
  PROFILE_SETTINGS_KEY,
} from '../src/core/graphicsProfileBootstrap.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';

function openVideo(t, state) {
  const dom = installDom();
  t.after(() => {
    settingsScreen.dispose();
    dom.restore();
  });
  const bus = createBus();
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  settingsScreen.mount(root, { state, bus, registry: { get: () => null }, helpers: {} });
  root.querySelector('#sf-settings-tab-video').click();
  const cap = root.querySelector('[data-sf-row="frame-cap"] select');
  return { root, cap, bus };
}

test('integrated graphics first-run guidance agrees with the chosen preset and cap', (t) => {
  const state = createGameState(4242);
  const gpu = { tier: 'integrated', software: false };
  state.render.gpu = gpu;
  assert.equal(applyFirstRunGraphicsPreset(state, gpu, null, {}), true);

  const { root, cap } = openVideo(t, state);
  const modes = root.querySelector('[data-sf-row="quality-mode"]').querySelectorAll('button');
  const balanced = modes.find((button) => button.dataset.action === 'choice:medium');
  assert.equal(balanced.getAttribute('aria-checked'), 'true');
  assert.equal(cap.querySelectorAll('option').find((option) => option.selected).value, '60');
  root.querySelector('[data-sf-row="video-advanced"]').click();
  const notes = root.querySelector('#sf-settings-pane').querySelectorAll('p');
  assert.ok(notes.some((note) => /first launch uses Balanced at 60 fps/.test(note.textContent)));
});

test('the Frame cap picker offers four choices and publishes a 45 fps selection', (t) => {
  const state = createGameState(4242);
  const { cap, bus } = openVideo(t, state);
  const options = cap.querySelectorAll('option');
  assert.deepEqual(options.map((option) => [option.value, option.textContent]), [
    ['30', '30 fps'], ['45', '45 fps'], ['60', '60 fps'], ['0', 'Uncapped'],
  ]);
  const changes = [];
  bus.on('settings:changed', (change) => changes.push(change));

  cap.value = options[1].value;
  dispatch(cap, 'change');
  assert.equal(state.settings.video.frameCap, 45);
  assert.equal(state.render.frameCap, 45);
  assert.deepEqual(changes, [{ section: 'video', key: 'frameCap', value: 45 }]);
});

test('a loaded 120 fps cap remains visible without becoming a new choice', (t) => {
  const state = createGameState(4242);
  const profile = JSON.stringify({ settings: { video: { frameCap: 120 } } });
  const storage = { getItem: (key) => key === PROFILE_SETTINGS_KEY ? profile : null };
  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storage), true);

  const { cap } = openVideo(t, state);
  const saved = cap.querySelectorAll('option').find((option) => option.selected);
  assert.equal(saved.textContent, '120 fps');
  assert.equal(saved.disabled, true);
  assert.equal(state.settings.video.frameCap, 120);
});
