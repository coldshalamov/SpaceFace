import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  applyFirstRunGraphicsPreset,
  bootstrapProfileSettingsBeforeRegistry,
  PROFILE_SETTINGS_KEY,
  publishChosenGraphicsProfile,
  readProfileSettings,
} from '../src/core/graphicsProfileBootstrap.js';
import { applyQualityPreset, detectGpu, qualityModeForVideo, resolveFrameCap } from '../src/core/videoSettingsDefaults.js';
import { installSlowFrameOffer } from '../src/render/slowFrameOffer.js';
import { save } from '../src/save/saveSystem.js';
import { settingsScreen } from '../src/ui/screens/settings.js';

function gpu(renderer) {
  return detectGpu({ getContext: () => ({
    getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1, UNMASKED_VENDOR_WEBGL: 2 }),
    getParameter: (key) => key === 1 ? renderer : '',
  }) });
}

function profileStorage(t, raw = null) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = {
    writes: 0,
    getItem: (key) => key === PROFILE_SETTINGS_KEY ? raw : null,
    setItem(key, value) {
      if (key !== PROFILE_SETTINGS_KEY) return;
      raw = value;
      this.writes++;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  return storage;
}

test('the first-run settings step picks the fixed picture for five machine profiles', () => {
  const rows = [
    ['Intel(R) Graphics', 12, 8, 'medium', 60],
    ['Google SwiftShader', 12, 8, 'low', 30],
    ['NVIDIA GeForce RTX 4060', 8, 2, 'medium', 60],
    ['NVIDIA GeForce RTX 4060', 2, 8, 'medium', 60],
    ['NVIDIA GeForce RTX 4060', 4, 4, 'high', 0],
  ];
  for (const [renderer, hardwareConcurrency, deviceMemory, preset, cap] of rows) {
    const state = createGameState(40);
    const nav = { hardwareConcurrency, deviceMemory };
    assert.equal(applyFirstRunGraphicsPreset(state, gpu(renderer), null, nav), true);
    const video = state.settings.video;
    assert.equal(video.qualityPreset, preset, renderer);
    assert.equal(video.frameCap, cap, renderer);
    assert.equal(video.resolution, 720, renderer);
    assert.equal(video.dynamicResolution, false, renderer);
    assert.equal(video.firstRunPresetChosen, true, renderer);
    assert.equal(qualityModeForVideo(video), 'manual', renderer);
  }
});

test('Balanced at 60 is saved once, skips the slow-frame offer, and keeps later manual choices', (t) => {
  const storage = profileStorage(t);
  const state = createGameState(40);
  const bus = createBus();
  const owner = Object.create(save);
  const integrated = gpu('Intel(R) Graphics');
  const software = gpu('Google SwiftShader');
  const nav = { hardwareConcurrency: 12, deviceMemory: 8 };

  bootstrapProfileSettingsBeforeRegistry(state, storage);
  assert.equal(applyFirstRunGraphicsPreset(state, integrated, storage, nav), true);
  assert.equal(resolveFrameCap({ cap: state.settings.video.frameCap, vsync: true }), 60);
  assert.equal(qualityModeForVideo({ ...state.settings.video, qualityMode: 'auto' }), 'manual');
  assert.equal(installSlowFrameOffer({ state, bus }), null);
  assert.deepEqual(applyQualityPreset(state.settings, 'medium').changed, []);
  assert.equal(applyFirstRunGraphicsPreset(state, software, storage, nav), false);
  assert.equal(storage.writes, 0);

  owner.init({ state, bus });
  t.after(() => owner.destroy());
  const pendingSaveOwner = { isSharedStoreSyncPending: () => true };
  assert.equal(publishChosenGraphicsProfile(state, bus, { storage, saveOwner: pendingSaveOwner }), false);
  owner._emitSharedStoreSynced({ ok: true, mirrorConfigured: true, error: 'mirror_slow' });
  assert.equal(storage.writes, 0);
  owner._emitSharedStoreSynced({ ok: true, mirrorConfigured: true });
  assert.equal(publishChosenGraphicsProfile(state, bus, { storage, saveOwner: owner }), false);
  assert.equal(storage.writes, 1);
  assert.equal(readProfileSettings(storage).video.firstRunPresetChosen, true);
  assert.equal(readProfileSettings(storage).video.frameCap, 60);

  const screen = Object.assign(Object.create(settingsScreen), { _render() {} });
  screen._applyPreset({ state, bus }, 'low');
  assert.equal(state.render.frameCap, 30);
  const writesAfterPlayerChoice = storage.writes;
  const relaunched = createGameState(41);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(relaunched, storage), true);
  assert.equal(applyFirstRunGraphicsPreset(relaunched, integrated, storage, nav), false);
  assert.equal(relaunched.settings.video.qualityPreset, 'low');
  assert.equal(relaunched.settings.video.frameCap, 30);
  assert.equal(relaunched.settings.video.firstRunPresetChosen, true);
  assert.equal(storage.writes, writesAfterPlayerChoice);
});

test('a pre-stamp profile retains its customized picture and raw storage', (t) => {
  const savedVideo = { qualityPreset: 'high', qualityMode: 'manual', frameCap: 45, resolution: 1080, bloom: false };
  const raw = JSON.stringify({ version: 1, settings: { video: savedVideo } });
  const storage = profileStorage(t, raw);
  const state = createGameState(40);
  const bus = createBus();
  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storage), true);
  assert.equal(applyFirstRunGraphicsPreset(state, gpu('Intel(R) Graphics'), storage), false);
  assert.equal(publishChosenGraphicsProfile(state, bus, { storage }), false);
  for (const [key, value] of Object.entries(savedVideo)) assert.equal(state.settings.video[key], value, key);
  assert.equal(state.settings.video.firstRunPresetChosen, undefined);
  assert.equal(storage.getItem(PROFILE_SETTINGS_KEY), raw);
  assert.equal(storage.writes, 0);

  const otherShell = createGameState(41);
  const waitingStorage = profileStorage(t);
  const pendingSaveOwner = { isSharedStoreSyncPending: () => true };
  const emitted = [];
  bus.on('settings:changed', (payload) => emitted.push(payload));
  const videoBeforeFirstRunChoice = { ...otherShell.settings.video };
  assert.equal(applyFirstRunGraphicsPreset(otherShell, gpu('Google SwiftShader'), waitingStorage), true);
  assert.equal(publishChosenGraphicsProfile(otherShell, bus, {
    storage: waitingStorage, saveOwner: pendingSaveOwner, videoBeforeFirstRunChoice,
  }), false);
  waitingStorage.setItem(PROFILE_SETTINGS_KEY, raw);
  save._emitSharedStoreSynced.call({ bus }, { ok: true, mirrorConfigured: true });
  assert.equal(otherShell.settings.video.frameCap, 45);
  assert.equal(otherShell.settings.video.firstRunPresetChosen, undefined);
  assert.deepEqual(emitted, []);
  assert.equal(waitingStorage.getItem(PROFILE_SETTINGS_KEY), raw);
});
