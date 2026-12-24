// RC-473, revised: the first-light offer is deleted outright — the title never stops a new player
// with a modal, and there is no offer path left to open. The calm accessibility preset stays whole
// and available in Settings › Access, and its markers still survive a save/profile round-trip.

import assert from 'node:assert/strict';
import test from 'node:test';

import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import * as accessibility from '../src/ui/accessibility.js';
import { applyFirstLightPreset, FIRST_LIGHT_PRESET } from '../src/ui/accessibility.js';
import { save } from '../src/save/saveSystem.js';
import { PROFILE_SETTINGS_KEY } from '../src/core/graphicsProfileBootstrap.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function makeBus() {
  const events = [];
  const handlers = new Map();
  return {
    events,
    emit(key, payload) { events.push([key, payload]); for (const fn of handlers.get(key) || []) fn(payload); },
    on(key, fn) {
      const set = handlers.get(key) || new Set();
      set.add(fn); handlers.set(key, set);
      return () => set.delete(fn);
    },
  };
}

function makeCtx(settings, { top = 'mainMenu' } = {}) {
  const bus = makeBus();
  const state = { settings };
  return {
    bus,
    state,
    screenManager: { top: () => top, hasScreen: () => true },
  };
}

function resetOfferState() {
  mainMenuScreen._shown = false;
  mainMenuScreen._showToken = 0;
  mainMenuScreen._offBus = [];
  mainMenuScreen._latestSave = undefined;
}

test.beforeEach(resetOfferState);
test.after(() => { resetOfferState(); delete mainMenuScreen._confirm; });

// The title never stops a new player with a modal, and the offer path no longer exists at all:
// no offer method, no offer copy, no gate in accessibility.js. The confirm seam that remains
// is the plain `_confirm` the New Game door reuses.
test('a fresh profile meets no first-light offer on the title', () => {
  assert.equal(mainMenuScreen._maybeOfferFirstLight, undefined, 'no offer entry point remains');
  assert.equal(mainMenuScreen._confirmFirstLight, undefined, 'the confirm seam was renamed');
  assert.equal(accessibility.shouldOfferFirstLight, undefined, 'no offer gate remains');
  assert.equal(typeof mainMenuScreen._confirm, 'function', 'the New Game confirm seam stays');
});

test('the calm preset still applies whole when the player chooses it in Settings › Access', () => {
  const settings = { video: {}, accessibility: {} };
  applyFirstLightPreset(settings, null);
  const access = settings.accessibility;
  assert.equal(access.motionPreference, 'reduce');
  assert.equal(access.flashReduce, FIRST_LIGHT_PRESET.flashReduce);
  assert.equal(access.highContrast, FIRST_LIGHT_PRESET.highContrast);
  assert.equal(access.textScale, FIRST_LIGHT_PRESET.textScale);
  assert.equal(access.captions, FIRST_LIGHT_PRESET.captions);
  assert.equal(settings.video.motionReduce, true, 'the runtime contract follows the reduce answer');
});

test('New Game with a save on disk still asks first, through the renamed _confirm seam', async () => {
  const settings = {};
  const ctx = makeCtx(settings);
  const seen = [];
  mainMenuScreen._latestSave = { slot: 'auto' };
  mainMenuScreen._confirm = (options) => { seen.push(options); return Promise.resolve(false); };

  mainMenuScreen._pick(ctx, 'newGame');
  await tick(); await tick();
  assert.equal(seen.length, 1, 'the confirm was asked once');
  assert.equal(seen[0].title, 'Start a new game?');
  assert.equal(ctx.bus.events.some(([key]) => key === 'ui:pushScreen'), false,
    'declining the confirm does not open New Game');
});

test('a save/profile round-trip keeps the asked flag and the settled choice', async () => {
  const priorStorage = globalThis.localStorage;
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); },
  };
  try {
    const settings = { video: {}, accessibility: {} };
    applyFirstLightPreset(settings, null);
    settings.accessibility.firstLightOffered = true;
    settings.accessibility.firstLightChoice = 'applied';

    save._writeProfileSettings.call({
      _profile: globalThis.localStorage,
      state: { settings },
      bus: { emit() {} },
      _queueSharedStoreMirror() {},
    });
    assert.ok(mem.has(PROFILE_SETTINGS_KEY), 'the profile was written');

    const restored = { settings: {} };
    save._loadProfileSettings.call({
      _profile: globalThis.localStorage,
      state: restored,
      _readProfileSettings: save._readProfileSettings,
    });
    const access = restored.settings.accessibility;
    assert.equal(access.firstLightOffered, true, 'a returning player is never re-offered');
    assert.equal(access.firstLightChoice, 'applied');
    assert.equal(access.textScale, FIRST_LIGHT_PRESET.textScale);
    assert.equal(access.motionPreference, 'reduce');
    assert.equal(restored.settings.video.motionReduce, true);
  } finally {
    if (priorStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = priorStorage;
  }
});
