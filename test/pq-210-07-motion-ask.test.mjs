// PQ-210.07 — revised twice, and the ask is now gone entirely (DEAD-PATHS-1, 2026-11-29).
// Ledger A2 (design/overhaul/08_INTERFACE.md §2): first boot never stops a player with a
// Full/Reduce question — the title is the first screen and the choice lives in Settings >
// Access. The old motionAsk screen, its registration and the shouldAskMotionPreference /
// firstBootScreenId ask path no longer exist; what remains is the stored answer
// (recordMotionChoice) and the runtime it drives.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import {
  MOTION_PREFERENCES,
  applyAccessibility,
  recordMotionChoice,
} from '../src/ui/accessibility.js';

test('PQ-210.07 as revised by 08_INTERFACE §2: the OS hint never asks, and never silently strips combat feel', () => {
  const state = createGameState(21007);
  assert.equal(state.settings.accessibility.motionPreference, 'full');
  assert.equal(state.settings.accessibility.motionAsked, false);
  // No first-boot question (ledger A2): the title is the first screen; the choice is in Settings > Access.
  assert.equal(state.settings.accessibility.motionPrompted, false,
    'a fresh profile has answered nothing — boot goes straight to the menu');

  const root = { classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, style: { setProperty() {} } };
  applyAccessibility(state.settings, root);
  assert.equal(state.settings.video.motionReduce, false, 'unasked Full stays Full even when the OS hint is on');

  const reduced = createGameState(21008);
  recordMotionChoice(reduced.settings, 'reduce');
  assert.equal(reduced.settings.accessibility.motionAsked, true);
  assert.equal(reduced.settings.accessibility.motionPreference, 'reduce');
  assert.equal(reduced.settings.video.motionReduce, true, 'Reduce is a stored answer');

  const full = createGameState(21009);
  recordMotionChoice(full.settings, 'full');
  assert.equal(full.settings.accessibility.motionAsked, true);
  assert.equal(full.settings.video.motionReduce, false, 'answering Full still counts as asked');

  const system = createGameState(21010);
  system.settings.accessibility.motionPreference = 'system';
  assert.ok(MOTION_PREFERENCES.includes('system'), 'System stays in Access');

  const ancientReduce = { video: { motionReduce: true } };
  applyAccessibility(ancientReduce, root);
  assert.equal(ancientReduce.video.motionReduce, true,
    'a profile that only had the old boolean Reduce keeps it');
});

test('PQ-210.07 retired: no motion-ask screen exists and boot pushes the main menu directly', () => {
  const uiRootSource = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  assert.doesNotMatch(uiRootSource, /motionAsk/,
    'boot no longer registers, waits for or pushes a motion ask screen');
  assert.doesNotMatch(uiRootSource, /shouldAskMotionPreference|firstBootScreenId/,
    'the always-false ask gate is gone from the boot path');
  assert.match(uiRootSource, /pushScreen\('mainMenu'\)/,
    'the first screen is the main menu, pushed directly');

  const accessSource = readFileSync(new URL('../src/ui/accessibility.js', import.meta.url), 'utf8');
  assert.doesNotMatch(accessSource,
    /export\s+(?:async\s+)?(?:function|const|let|var)\s+(?:shouldAskMotionPreference|firstBootScreenId|FIRST_BOOT_MOTION_ASK_ID|MOTION_ASK_CHOICES)\b/,
    'the ask helpers are gone from the accessibility module — no ask gate is exported to come back');

  assert.equal(existsSync(new URL('../src/ui/screens/motionAsk.js', import.meta.url)), false,
    'the motionAsk screen module is deleted, not merely unregistered');

  // The ask's leftovers must not survive either: no CSS still dresses a screen that cannot mount.
  const kitSource = readFileSync(new URL('../styles/kit.css', import.meta.url), 'utf8');
  assert.doesNotMatch(kitSource, /data-screen="motionAsk"/,
    'no kit rule still paints the retired ask screen');

  // The live Settings path keeps its three-way choice.
  const settingsSource = readFileSync(new URL('../src/ui/screens/settings.js', import.meta.url), 'utf8');
  assert.match(settingsSource, /'Follow system'/);
  assert.match(settingsSource, /recordMotionChoice/);
});

test('PQ-210.07: picking Reduce in Settings stores it and applies the calm path', () => {
  const state = createGameState(21012);
  recordMotionChoice(state.settings, 'reduce');
  assert.equal(state.settings.accessibility.motionPreference, 'reduce');
  assert.equal(state.settings.accessibility.motionAsked, true);
  assert.equal(state.settings.accessibility.motionPrompted, true);
  assert.equal(state.settings.video.motionReduce, true, 'the runtime contract follows the stored answer');
});
