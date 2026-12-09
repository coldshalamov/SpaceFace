// An old profile or save written before the sun-shadow default migration carries
// video.shadows:true with no shadowsDefaultVersion stamp. Every path that reads settings must
// migrate it once to off, otherwise the old true defeats the shipped default on the very next
// launch and the settings write then stores it with a stamp, making it permanent.
// Run: node --test test/sweep-shadows-migration.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SHADOWS_DEFAULT_VERSION } from '../src/core/graphicsProfileBootstrap.js';
import { save } from '../src/save/saveSystem.js';

const KEY = 'sf.settings.profile.v1';

function fakeStorage(initial) {
  const store = new Map();
  if (initial !== undefined) store.set(KEY, JSON.stringify({ version: 1, settings: initial }));
  return {
    store,
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };
}

function launch(profileSettings) {
  globalThis.localStorage = fakeStorage(profileSettings);
  const state = createGameState(4242);
  save.init({ state, bus: createBus(), helpers: {}, registry: { get: () => null } });
  return state;
}

const prevStorage = globalThis.localStorage;
test.after(() => {
  if (prevStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = prevStorage;
});

test('an old unstamped profile with shadows on loads with sun shadows off', () => {
  const state = launch({ video: { shadows: true } });
  save._loadProfileSettings();
  assert.equal(state.settings.video.shadows, false);
  assert.equal(state.settings.video.shadowsDefaultVersion, SHADOWS_DEFAULT_VERSION);
});

test('an old save slot with shadows on restores with sun shadows off', () => {
  const state = launch(undefined);
  save._restoreSettings({ video: { shadows: true } });
  assert.equal(state.settings.video.shadows, false);
  assert.equal(state.settings.video.shadowsDefaultVersion, SHADOWS_DEFAULT_VERSION);
});

test('an old profile with shadows on cannot override a save that had them off or absent', () => {
  for (const savedSettings of [{ video: { shadows: false } }, {}]) {
    const state = launch({ video: { shadows: true } });
    save._restoreSettings(savedSettings);
    assert.equal(state.settings.video.shadows, false,
      `restored shadows stayed off for save payload ${JSON.stringify(savedSettings)}`);
    assert.equal(state.settings.video.shadowsDefaultVersion, SHADOWS_DEFAULT_VERSION);
  }
});
