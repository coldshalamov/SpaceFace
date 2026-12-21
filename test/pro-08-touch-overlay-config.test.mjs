// PRO-08 — the touch controls have a size and a layout.
//
// `controls.touch` carries { enabled, scale, layout }: a phone pilot can grow the controls or mirror
// them for a left thumb. These tests pin the vocabulary (clamp, snap, known layouts), the pure
// settings read, and that both keys survive a real save round-trip while a hostile or legacy value
// cannot write anything outside the authored range. The phone deck that applies them on screen is
// pinned by test/mobile-flight.test.mjs.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TOUCH_LAYOUTS,
  TOUCH_LAYOUT_DEFAULT,
  TOUCH_SCALE_DEFAULT,
  TOUCH_SCALE_MAX,
  TOUCH_SCALE_MIN,
  normalizeTouchLayout,
  normalizeTouchScale,
  readTouchOverlayConfig,
} from '../src/systems/touch.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { campaignStore } from './helpers/campaignStore.mjs';

// ---------------------------------------------------------------------------
// The vocabulary itself.
// ---------------------------------------------------------------------------

test('PRO-08: a scale is clamped to the slider range and snapped to the step', () => {
  assert.equal(TOUCH_SCALE_MIN, 0.8);
  assert.equal(TOUCH_SCALE_MAX, 1.6);
  assert.equal(normalizeTouchScale(undefined), TOUCH_SCALE_DEFAULT);
  assert.equal(normalizeTouchScale(1), 1);

  assert.equal(normalizeTouchScale(0.2), TOUCH_SCALE_MIN, 'too small clamps up to the floor');
  assert.equal(normalizeTouchScale(99), TOUCH_SCALE_MAX, 'absurdly large clamps down to the ceiling');
  assert.equal(normalizeTouchScale(1.234), 1.25, 'an off-step value snaps to the authored step');
  assert.equal(normalizeTouchScale(NaN), TOUCH_SCALE_DEFAULT, 'NaN falls back rather than writing NaN');
  assert.equal(normalizeTouchScale(-3), TOUCH_SCALE_DEFAULT, 'a negative scale is not a scale');
  assert.equal(normalizeTouchScale('abc'), TOUCH_SCALE_DEFAULT, 'a string is not a scale');
  assert.equal(normalizeTouchScale('1.4'), 1.4, 'a numeric string from a hand-edited save is accepted');
});

test('PRO-08: there are exactly three layouts and an unknown one falls back to standard', () => {
  assert.deepEqual([...TOUCH_LAYOUTS], ['standard', 'lefty', 'compact']);
  assert.equal(normalizeTouchLayout('lefty'), 'lefty');
  assert.equal(normalizeTouchLayout('compact'), 'compact');
  assert.equal(normalizeTouchLayout(undefined), TOUCH_LAYOUT_DEFAULT);
  assert.equal(normalizeTouchLayout('diamond'), TOUCH_LAYOUT_DEFAULT,
    'an invented layout is refused, not passed through into a class attribute');
});

// ---------------------------------------------------------------------------
// The read: legacy saves are untouched, new saves are honoured.
// ---------------------------------------------------------------------------

test('PRO-08: a save with no touch size or layout keeps the authored layout', () => {
  assert.deepEqual(readTouchOverlayConfig({ controls: { touch: { enabled: null } } }),
    { scale: 1, layout: 'standard' });
  assert.deepEqual(readTouchOverlayConfig(undefined), { scale: 1, layout: 'standard' },
    'no settings at all still yields a usable layout');
});

test('PRO-08: readTouchOverlayConfig returns the player choice, normalized', () => {
  const cfg = readTouchOverlayConfig({ controls: { touch: { enabled: true, scale: 1.35, layout: 'lefty' } } });
  assert.equal(cfg.scale, 1.35);
  assert.equal(cfg.layout, 'lefty');
});

// ---------------------------------------------------------------------------
// Persistence: the choice must survive a save/reload, and a hostile save must be neutralized.
// ---------------------------------------------------------------------------

test('PRO-08: a chosen size and layout survive a real save/load round-trip', async t => {
  const { store } = await campaignStore(t);
  const profile = openPlayerProfile(store, 'test');
  await profile.ready;

  const state = createGameState(11);
  const bus = createBus();
  const writer = Object.create(save);
  writer.init({ state, bus, helpers: { playerProfile: profile }, registry: { get: () => null } });

  state.settings.controls.touch = { enabled: true, scale: 1.25, layout: 'lefty' };
  bus.emit('settings:changed', { section: 'controls', key: 'touch', value: state.settings.controls.touch });

  assert.ok((await writer.drainProfileWrites()).ok);
  const entry = await store.profile().read('settings');
  const stored = JSON.parse(new TextDecoder().decode(entry.payload));
  assert.equal(stored.settings.controls.touch.scale, 1.25, 'the profile store keeps the chosen size');
  assert.equal(stored.settings.controls.touch.layout, 'lefty', 'the profile store keeps the chosen layout');

  // A later boot reads that same profile back through the sanitizer the real load path uses.
  const booted = createGameState(22);
  const reopened = openPlayerProfile(store, 'test');
  await reopened.ready;
  Object.create(save).init({ state: booted, bus: createBus(), helpers: { playerProfile: reopened },
    registry: { get: () => null } });

  assert.equal(booted.settings.controls.touch.scale, 1.25, 'the chosen size survives a reload');
  assert.equal(booted.settings.controls.touch.layout, 'lefty', 'the chosen layout survives a reload');
});

test('PRO-08: a hostile or legacy touch object is normalized rather than trusted', () => {
  // Out of range, off-step, wrong types, and an invented layout — all through the real load path.
  const load = (touch) => {
    const state = createGameState(11);
    const reader = Object.create(save);
    reader.init({ state, bus: createBus(), helpers: { playerProfile: makeStorage() }, registry: { get: () => null } });
    reader._restoreSettings({ controls: { touch } });
    return state.settings.controls.touch;
  };

  const oversized = load({ enabled: true, scale: 99, layout: 'diamond' });
  assert.equal(oversized.scale, TOUCH_SCALE_MAX, 'an oversized scale is clamped to the ceiling');
  assert.equal(oversized.layout, undefined, 'an invented layout is dropped, not stored');

  assert.equal(load({ enabled: null, scale: 0.01 }).scale, TOUCH_SCALE_MIN);
  assert.equal(load({ enabled: null, scale: 'huge' }).scale, undefined, 'a non-numeric scale is dropped');

  const legacy = load({ enabled: true });
  assert.equal(legacy.scale, undefined, 'a legacy save gains no invented size');
  assert.equal(legacy.layout, undefined, 'a legacy save gains no invented layout');
  assert.deepEqual(readTouchOverlayConfig({ controls: { touch: legacy } }),
    { scale: 1, layout: 'standard' }, 'and therefore still reads as the authored layout');

  const corrupted = load('yes');
  assert.equal(corrupted.enabled, null,
    'a corrupted touch block still yields the auto-detect tri-state rather than throwing');
});

function makeStorage() {
  const map = new Map();
  return {
    getItem(key) { key = String(key); return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(String(key)); },
    clear() { map.clear(); },
  };
}

