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

test('Render resolution offers a middle step and publishes a numeric setting', (t) => {
  const state = createGameState(4242);
  const { root, bus } = openVideo(t, state);
  const picker = root.querySelector('[data-sf-row="render-resolution"] select');
  assert.deepEqual(picker.querySelectorAll('option').map(o => o.value), ['720', '900', '1080', 'native']);
  const changes = [];
  bus.on('settings:changed', change => changes.push(change));
  picker.value = '900';
  dispatch(picker, 'change');
  assert.equal(state.settings.video.resolution, 900);
  assert.deepEqual(changes, [{ section: 'video', key: 'resolution', value: 900 }]);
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

test('Video tab has no VSync row: the loop is display-paced either way', (t) => {
  const state = createGameState(4242);
  const { root } = openVideo(t, state);
  assert.equal(root.querySelector('[data-sf-row="vsync"]'), null, 'no VSync row is offered');
  assert.ok(!root.querySelector('#sf-settings-pane').textContent.includes('VSync'),
    'the Video pane never names VSync');
});

test('changing only the frame cap does not relabel Quality mode on revisit', (t) => {
  const state = createGameState(4242);
  const { root, cap } = openVideo(t, state);
  const checked = () => root.querySelector('[data-sf-row="quality-mode"]')
    .querySelectorAll('button').find((button) => button.getAttribute('aria-checked') === 'true');
  assert.equal(checked().dataset.action, 'choice:medium', 'Balanced starts lit');

  cap.value = '30';
  dispatch(cap, 'change');
  assert.equal(state.settings.video.frameCap, 30);
  assert.equal(state.settings.video.qualityPreset, 'medium', 'the applied preset is still Balanced');

  // Leave and come back: the lit mode is driven by the applied preset, not the cap row.
  root.querySelector('#sf-settings-tab-audio').click();
  root.querySelector('#sf-settings-tab-video').click();
  assert.equal(checked().dataset.action, 'choice:medium', 'Balanced still reads lit after the revisit');
});

test('Hardware preset None is a disabled placeholder, and a real preset still applies', (t) => {
  const state = createGameState(4242);
  const { root } = openVideo(t, state);
  root.querySelector('[data-sf-row="video-advanced"]').click();
  const hardware = () => root.querySelector('[data-sf-row="hardware-preset"] select');
  const none = hardware().querySelectorAll('option').find((option) => option.value === 'none');
  assert.equal(none.disabled, true, 'None cannot be picked: it did nothing when picked');

  hardware().value = 'igpu60';
  dispatch(hardware(), 'change');
  assert.equal(state.settings.video.qualityPreset, 'igpu60', 'picking iGPU 60 applies it');
  const after = hardware().querySelectorAll('option');
  assert.equal(after.find((option) => option.selected).value, 'igpu60');
  assert.equal(after.find((option) => option.value === 'none').disabled, true,
    'None stays a disabled placeholder beside the applied preset');
});

test('Advanced video has no Render graph switch or its GTAO note', (t) => {
  const state = createGameState(4242);
  const { root } = openVideo(t, state);
  root.querySelector('[data-sf-row="video-advanced"]').click();
  const pane = root.querySelector('#sf-settings-pane');
  assert.ok(pane.querySelector('[data-sf-row="hdr-energy-materials"]'), 'advanced controls are open');
  assert.equal(pane.querySelector('[data-sf-row="render-graph"]'), null);
  assert.doesNotMatch(pane.textContent, /GTAO needs High quality/);
});

test('a legacy Render graph value neither blanks the preset lamp nor changes when picking a preset', (t) => {
  const state = createGameState(4242);
  const profile = JSON.stringify({ settings: { video: { renderGraph: true } } });
  const storage = { getItem: (key) => key === PROFILE_SETTINGS_KEY ? profile : null };
  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storage), true);
  const { root, bus } = openVideo(t, state);
  const mode = (id) => root.querySelector('[data-sf-row="quality-mode"]')
    .querySelectorAll('button').find((button) => button.dataset.action === 'choice:' + id);
  const writes = [];
  bus.on('settings:changed', (change) => writes.push(change.key));
  assert.equal(mode('medium').getAttribute('aria-checked'), 'true');
  mode('low').click();
  assert.equal(mode('low').getAttribute('aria-checked'), 'true');
  assert.equal(state.settings.video.qualityPreset, 'low');
  assert.equal(state.settings.video.renderGraph, true);
  assert.ok(!writes.includes('renderGraph'));
});
