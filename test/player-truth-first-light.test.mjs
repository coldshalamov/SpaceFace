// Player truth for the deleted first-light offer: the prompt was never shown and its path is
// gone for good. A new player meets the plain title; the calm bundle lives only behind the
// Settings > Access preset button (applyFirstLightPreset), and the title's confirm seam is the
// plain `_confirm` the New Game door reuses.

import test from 'node:test';
import assert from 'node:assert/strict';

import * as mainMenu from '../src/ui/screens/mainMenu.js';
import * as accessibility from '../src/ui/accessibility.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { applyFirstLightPreset, FIRST_LIGHT_PRESET } from '../src/ui/accessibility.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

test.after(() => { delete mainMenuScreen._confirm; mainMenuScreen._latestSave = undefined; });

test('the title carries no first-light offer to show or answer', () => {
  assert.equal(mainMenu.FIRST_LIGHT_OFFER, undefined, 'the offer copy is deleted');
  assert.equal(mainMenuScreen._maybeOfferFirstLight, undefined, 'no offer entry point remains');
  assert.equal(mainMenuScreen._confirmFirstLight, undefined, 'the old confirm seam was renamed');
  assert.equal(mainMenuScreen._bindLoadingHidden, undefined, 'the loading-hidden retry hook is gone');
  assert.equal(accessibility.shouldOfferFirstLight, undefined, 'no offer gate remains');
});

test('the calm preset still applies whole from Settings > Access', () => {
  const settings = { video: {}, accessibility: {} };
  assert.equal(applyFirstLightPreset(settings, null), true);
  const a = settings.accessibility;
  for (const key of Object.keys(FIRST_LIGHT_PRESET)) {
    assert.equal(a[key], FIRST_LIGHT_PRESET[key], `${key} follows the preset`);
  }
  assert.equal(a.motionPreference, 'reduce');
  assert.equal(a.firstLightChoice, 'applied');
  assert.equal(settings.video.motionReduce, true, 'the runtime contract follows the reduce answer');
});

test('New Game with a save on disk asks through the renamed _confirm seam', async () => {
  const events = [];
  const ctx = {
    bus: {
      emit: (key, payload) => events.push([key, payload]),
      on: () => () => {},
    },
    state: { settings: {} },
    screenManager: { top: () => 'mainMenu', hasScreen: () => true },
  };
  const seen = [];
  mainMenuScreen._latestSave = { slot: 'auto' };
  mainMenuScreen._confirm = (options) => { seen.push(options); return Promise.resolve(false); };

  mainMenuScreen._pick(ctx, 'newGame');
  await tick(); await tick();

  assert.equal(seen.length, 1, 'the confirm was asked once');
  assert.equal(seen[0].title, 'Start a new game?');
  assert.equal(events.some(([key]) => key === 'ui:pushScreen'), false,
    'declining the confirm does not open New Game');
});
