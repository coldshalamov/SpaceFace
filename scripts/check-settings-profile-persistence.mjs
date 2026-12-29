// Guards profile-level settings persistence: accessibility/control/video/audio preferences must
// survive boot, New Game resets, and old save loads without turning run difficulty into a global.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';

import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { probeStore, readSettings } from './lib/probeSaves.mjs';

const root = mkdtempSync(join(tmpdir(), 'spaceface-profile-'));
process.once('exit', () => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
const store = probeStore(root);
const profile = openPlayerProfile(store, 'check');
await profile.ready;

function initSave(state) {
  const bus = createBus();
  save.init({ state, bus, helpers: {}, registry: { get: () => null } });
  return { bus, save };
}

const first = createGameState(11);
const firstRuntime = initSave(first);
first.settings.uiScale = 1.45;
first.settings.gameplay.damageNumbers = false;
first.settings.audio.master = 0.23;
first.settings.audio.mono = true;
first.settings.audio.nightMode = true;
first.settings.video.motionReduce = true;
first.settings.video.renderScale = 1.1;
first.settings.accessibility.highContrast = true;
first.settings.accessibility.flashReduce = true;
first.settings.controls.gamepad.deadzone = 0.31;
first.settings.controls.touch = { enabled: false };
first.settings.controls.bindings = { boost: ['ShiftRight'] };
first.settings.gameplay.autosaveIntervalS = 300;
first.settings.gameplay.tutorialHints = false;
first.settings.gameplay.chaseTrackpad = 'precision';
first.settings.gameplay.difficulty = 'ironman';
firstRuntime.bus.emit('settings:changed', { section: 'accessibility', key: 'highContrast', value: true });

assert.deepEqual(await profile.flush(), { ok: true });
const stored = await readSettings(store);
assert.equal(stored.settings.gameplay.chaseTrackpad, 'precision');
assert.equal(stored.settings.accessibility.highContrast, true, 'profile store should persist accessibility choices');
assert.equal(stored.settings.video.motionReduce, true, 'profile store should persist reduce-motion');
assert.equal(stored.settings.controls.gamepad.deadzone, 0.31, 'profile store should persist controller preferences');
assert.equal(stored.settings.gameplay.autosaveIntervalS, 300, 'profile store should persist autosave preference');
assert.equal(stored.settings.gameplay.tutorialHints, false, 'profile store should persist tutorial preference');
assert.equal(stored.settings.gameplay.difficulty, undefined, 'profile store must not globalize run difficulty');
assert.equal(stored.settings.gameplay.physicsBackend, undefined, 'profile store must not persist runtime backend forks');
assert.equal(stored.settings.audio.mono, true, 'profile store should persist mono audio');
assert.equal(stored.settings.audio.nightMode, true, 'profile store should persist night mode');

// Re-open from the actual record, without reusing the first writer's in-memory view.
await openPlayerProfile(probeStore(root), 'check').ready;
const booted = createGameState(22);
initSave(booted);
assert.equal(booted.settings.gameplay.chaseTrackpad, 'precision');
assert.equal(booted.settings.uiScale, 1.45, 'boot should load profile UI scale');
assert.equal(booted.settings.gameplay.damageNumbers, false, 'boot should load profile damage-number preference');
assert.equal(booted.settings.audio.master, 0.23, 'boot should load profile audio');
assert.equal(booted.settings.audio.mono, true, 'boot should load profile mono audio');
assert.equal(booted.settings.audio.nightMode, true, 'boot should load profile night mode');
assert.equal(booted.settings.video.motionReduce, true, 'boot should load profile accessibility-backed video');
assert.equal(booted.settings.accessibility.highContrast, true, 'boot should load profile accessibility');
assert.equal(booted.settings.controls.gamepad.deadzone, 0.31, 'boot should load profile controls');
assert.equal(booted.settings.controls.touch.enabled, false, 'boot should load profile touch preference');
assert.deepEqual(booted.settings.controls.bindings, { boost: ['ShiftRight'] }, 'boot should load profile keybinds');
assert.equal(booted.settings.gameplay.autosaveIntervalS, 300, 'boot should load profile autosave preference');
assert.equal(booted.settings.gameplay.tutorialHints, false, 'boot should load profile tutorial preference');
assert.equal(booted.settings.gameplay.difficulty, 'standard', 'boot profile must leave default run difficulty alone');

booted.settings.accessibility.highContrast = false;
booted.settings.video.motionReduce = false;
booted.settings.audio.master = 0.9;
booted.settings.controls.gamepad.deadzone = 0.05;
booted.settings.gameplay.autosaveIntervalS = 60;
booted.settings.gameplay.tutorialHints = true;
booted.settings.gameplay.chaseTrackpad = 'off';
booted.settings.gameplay.difficulty = 'veteran';
save._restoreSettings({
  accessibility: { highContrast: false, flashReduce: false },
  video: { motionReduce: false, renderScale: 0.55 },
  audio: { master: 0.9, mono: false, nightMode: false },
  controls: { gamepad: { enabled: true, deadzone: 0.05, invertY: false }, touch: { enabled: true } },
  gameplay: { autosaveIntervalS: 60, tutorialHints: true, difficulty: 'veteran', physicsBackend: 'legacy' },
});

assert.equal(booted.settings.accessibility.highContrast, true, 'profile accessibility should override old save accessibility');
assert.equal(booted.settings.accessibility.flashReduce, true, 'profile flash preference should override old save accessibility');
assert.equal(booted.settings.video.motionReduce, true, 'profile reduce-motion should override old save video');
assert.equal(booted.settings.video.renderScale, 1.1, 'profile video preference should override old save video');
assert.equal(booted.settings.audio.master, 0.23, 'profile audio should override old save audio');
assert.equal(booted.settings.audio.mono, true, 'profile mono audio should override slot audio');
assert.equal(booted.settings.audio.nightMode, true, 'profile night mode should override slot audio');
assert.equal(booted.settings.controls.gamepad.deadzone, 0.31, 'profile controls should override old save controls');
assert.equal(booted.settings.controls.touch.enabled, false, 'profile touch mode should override old save controls');
assert.deepEqual(booted.settings.controls.bindings, { boost: ['ShiftRight'] },
  'profile keybind map must atomically replace migrated old-save bindings');
assert.equal(booted.settings.controls.masslineBindingProfile, 'space-v1',
  'the current profile must retain Space-primary Massline behavior across an old save load');
assert.equal(booted.settings.gameplay.autosaveIntervalS, 300, 'profile autosave should override old save preference');
assert.equal(booted.settings.gameplay.tutorialHints, false, 'profile tutorial preference should override old save preference');
assert.equal(booted.settings.gameplay.chaseTrackpad, 'precision', 'an old slot cannot disable the trackpad profile');
assert.equal(booted.settings.gameplay.difficulty, 'veteran', 'save-slot difficulty should remain run-scoped');
assert.equal(booted.settings.gameplay.physicsBackend, 'rapier-dynamic', 'restored settings must canonicalize physics backend');

// With no profile override, slot settings survive the real serializer, JSON storage, and
// settings restore owner. These additive v18 fields need no migration: missing legacy fields
// retain the current defaults. Test false as well as true so truthy merges cannot pass.
await openPlayerProfile(probeStore(join(root, 'empty')), 'check').ready;
const defaults = createGameState(33).settings;
const preferences = (settings) => ({
  glassPreset: settings.glassPreset,
  mono: settings.audio.mono,
  nightMode: settings.audio.nightMode,
});
assert.deepEqual(preferences(defaults), { glassPreset: 'clean', mono: false, nightMode: false });
for (const choices of [
  { glassPreset: 'clean', mono: false, nightMode: false },
  { glassPreset: 'hauler', mono: true, nightMode: false },
  { glassPreset: 'fighter', mono: false, nightMode: true },
  { glassPreset: 'hauler', mono: true, nightMode: true },
]) {
  const source = createGameState(44);
  initSave(source);
  source.settings.glassPreset = choices.glassPreset;
  source.settings.audio.mono = choices.mono;
  source.settings.audio.nightMode = choices.nightMode;
  const disk = JSON.parse(JSON.stringify(save.serializeData()));
  assert.deepEqual(preferences(disk.settings), choices, 'slot serializer must retain every choice');
  source.settings.glassPreset = 'clean';
  source.settings.audio.mono = !choices.mono;
  source.settings.audio.nightMode = !choices.nightMode;
  assert.deepEqual(preferences(disk.settings), choices, 'serialized settings must not alias live state');

  const target = createGameState(55);
  initSave(target);
  target.settings.glassPreset = 'fighter';
  target.settings.audio.mono = !choices.mono;
  target.settings.audio.nightMode = !choices.nightMode;
  save._restoreSettings(disk.settings);
  assert.deepEqual(preferences(target.settings), choices, 'slot restore must retain explicit choices');
  assert.deepEqual(preferences(save.serializeData().settings), choices, 'restored choices must reserialize');
}
const legacy = createGameState(66);
initSave(legacy);
save._restoreSettings({ audio: { master: 0.41 } });
assert.deepEqual(preferences(legacy.settings), preferences(defaults), 'legacy slots retain additive defaults');
assert.equal(legacy.settings.audio.master, 0.41, 'legacy slot audio still restores');

console.log('Settings profile persistence OK - profile precedence, slot round trips, and legacy additive defaults.');
