import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { applyQualityPreset, qualityModeForVideo } from '../src/core/videoSettingsDefaults.js';
import {
  PROFILE_SETTINGS_KEY,
  bootstrapProfileSettingsBeforeRegistry,
  mergeProfileSettings,
  publishChosenGraphicsProfile,
  readProfileSettings,
} from '../src/core/graphicsProfileBootstrap.js';
import {
  AUDIO_DEFAULT_MUTE_VERSION, GAME_MOTION_DEFAULT_VERSION, SHADOWS_DEFAULT_VERSION, STUNT_MOMENTS_DEFAULT_VERSION,
} from '../src/core/defaultSettings.js';
import { profileGameplaySnapshot } from '../src/save/profileSettings.js';

function storageWith(raw) {
  let writes = 0;
  return {
    getItem(key) { return key === PROFILE_SETTINGS_KEY ? raw : null; },
    setItem() { writes++; },
    writes() { return writes; },
  };
}

const phoneEnvironment = {
  navigator: { userAgent: 'iPhone', maxTouchPoints: 5 },
  innerWidth: 390,
  innerHeight: 844,
  matchMedia: (query) => ({ matches: query === '(pointer: coarse)' }),
};

test('fresh phone profiles start at fixed 720p with Balanced effects', () => {
  const storage = storageWith(null);
  const state = createGameState(1);
  bootstrapProfileSettingsBeforeRegistry(state, storage, phoneEnvironment);
  assert.equal(state.settings.video.resolution, 720);
  assert.equal(state.settings.video.qualityPreset, 'medium');
  assert.equal(state.settings.video.qualityMode, 'manual');
  assert.equal(state.settings.video.frameCap, 60);
  assert.equal(state.settings.video.bloom, true);
  assert.equal(state.settings.video.bloomLevels, 2);
  assert.equal(state.settings.video.particleQuality, 'medium');
  assert.equal(state.settings.video.shadows, false);
  assert.equal(storage.writes(), 0);
});

test('a fresh tablet or UA-only mobile profile keeps the same Balanced default', () => {
  const tablet = { navigator: { userAgent: 'Android', maxTouchPoints: 5 }, innerWidth: 1024, innerHeight: 768,
    matchMedia: (query) => ({ matches: query === '(pointer: coarse)' }) };
  const state = createGameState(2);
  bootstrapProfileSettingsBeforeRegistry(state, storageWith(null), tablet);
  assert.equal(state.settings.video.resolution, 720);
  assert.equal(state.settings.video.qualityPreset, 'medium');
  assert.equal(state.settings.video.qualityMode, 'manual');
  assert.equal(state.settings.video.frameCap, 60);

  const uaOnly = createGameState(3);
  bootstrapProfileSettingsBeforeRegistry(uaOnly, storageWith(null), { navigator: { userAgent: 'iPhone' } });
  assert.equal(uaOnly.settings.video.qualityPreset, 'medium');
});

test('an explicitly prepared Phone choice can still be published once to the save owner', () => {
  const state = createGameState(1);
  applyQualityPreset(state.settings, 'phone');
  const events = [];
  const bus = { emit: (...args) => events.push(args) };
  assert.equal(publishChosenGraphicsProfile(state, bus, { storage: storageWith(null) }), true);
  assert.deepEqual(events, [['settings:changed', { section: 'video', key: 'qualityPreset', value: 'phone' }]]);

  const stored = storageWith(JSON.stringify({ settings: { video: { qualityPreset: 'phone' } } }));
  assert.equal(publishChosenGraphicsProfile(state, bus, { storage: stored }), false,
    'a profile that already stores a video choice is never rewritten by boot');
  assert.equal(events.length, 1);

  const desktop = createGameState(2);
  bootstrapProfileSettingsBeforeRegistry(desktop, storageWith(null), {});
  assert.equal(publishChosenGraphicsProfile(desktop, bus, { storage: storageWith(null) }), false);
  assert.equal(events.length, 1);
});

test('phone bootstrap keeps a saved video profile and desktop keeps Balanced', () => {
  const raw = JSON.stringify({ settings: { video: { qualityPreset: 'high', qualityMode: 'manual', frameCap: 0 } } });
  const storage = storageWith(raw);
  const saved = createGameState(1);
  bootstrapProfileSettingsBeforeRegistry(saved, storage, phoneEnvironment);
  assert.equal(saved.settings.video.qualityPreset, 'high');
  assert.equal(saved.settings.video.qualityMode, 'manual');
  assert.equal(saved.settings.video.frameCap, 0);
  assert.equal(storage.getItem(PROFILE_SETTINGS_KEY), raw);
  assert.equal(storage.writes(), 0);

  const desktop = createGameState(1);
  bootstrapProfileSettingsBeforeRegistry(desktop, storageWith(null), {});
  assert.equal(desktop.settings.video.qualityPreset, 'medium');
  assert.equal(desktop.settings.video.frameCap, 60);
});

test('pre-registry bootstrap applies current graphics profile without rewriting raw bytes', () => {
  const raw = JSON.stringify({
    version: 1,
    updatedAt: 'frozen',
    settings: { video: { renderScale: 0.85, pixelRatioCap: 2, shadows: false, particleQuality: 'medium' } },
  });
  const storage = storageWith(raw);
  const state = createGameState(1);

  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storage), true);
  assert.equal(state.settings.video.renderScale, 0.85);
  assert.equal(state.settings.video.shadows, false);
  assert.equal(state.settings.video.particleQuality, 'medium');
  assert.equal(qualityModeForVideo(state.settings.video), 'manual',
    'an older custom render scale remains a manual choice after merging current defaults');
  assert.equal(storage.getItem(PROFILE_SETTINGS_KEY), raw);
  assert.equal(storage.writes(), 0);
});

test('unstamped Cinematic migrates to Flow, and the retired heavy-fight slow-motion switch is dropped on read', () => {
  const raw = JSON.stringify({ settings: {
    gameplay: { stuntMoments: 'cinematic' }, accessibility: { slowMotionInHeavyFights: false },
  } });
  const storage = storageWith(raw);
  const state = createGameState(1);
  assert.equal(state.settings.gameplay.stuntMoments, 'flow');
  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storage), true);
  assert.equal(state.settings.gameplay.stuntMoments, 'flow');
  assert.equal(state.settings.gameplay.stuntMomentsDefaultVersion, STUNT_MOMENTS_DEFAULT_VERSION);
  assert.equal(state.settings.accessibility.slowMotionInHeavyFights, undefined,
    'combat pace is gone, so its old switch does not survive a profile read');
  assert.equal(storage.getItem(PROFILE_SETTINGS_KEY), raw);
  assert.equal(storage.writes(), 0);
});

test('a later explicit Cinematic choice survives profile snapshot and legacy save restore', () => {
  const state = createGameState(1);
  state.settings.gameplay.stuntMoments = 'cinematic';
  const savedProfile = { gameplay: profileGameplaySnapshot(state.settings.gameplay) };
  assert.equal(savedProfile.gameplay.stuntMomentsDefaultVersion, STUNT_MOMENTS_DEFAULT_VERSION);
  const legacySave = mergeProfileSettings(createGameState(2).settings, { gameplay: { stuntMoments: 'cinematic' } });
  assert.equal(legacySave.gameplay.stuntMoments, 'flow');
  const restored = mergeProfileSettings(legacySave, savedProfile);
  assert.equal(restored.gameplay.stuntMoments, 'cinematic');
  assert.equal(mergeProfileSettings(restored, { gameplay: { gameSpeed: 0.8 } }).gameplay.stuntMoments, 'cinematic');
});

test('legacy Balanced and Auto effects pin their saved picture and compatible frame cap', () => {
  const balanced = createGameState(22);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(balanced, storageWith(JSON.stringify({
    settings: { video: { renderScale: 1, pixelRatioCap: 2, qualityPreset: 'medium', frameCap: 0 } },
  }))), true);
  assert.equal(qualityModeForVideo(balanced.settings.video), 'manual');
  assert.equal(balanced.settings.video.frameCap, 60);

  for (const qualityMode of ['auto', 'manual']) {
    const state = createGameState(23);
    bootstrapProfileSettingsBeforeRegistry(state, storageWith(JSON.stringify({
      settings: { video: { renderScale: 0.75, qualityPreset: 'low', qualityMode, bloom: false,
        particleQuality: 'low', frameCap: 30, autoFrameCapVersion: 1 } },
    })));
    const video = state.settings.video;
    assert.equal(qualityModeForVideo(video), 'manual');
    assert.equal(video.qualityPreset, 'low');
    assert.equal(video.bloom, false);
    assert.equal(video.particleQuality, 'low');
    assert.equal(video.frameCap, 30);
    assert.equal(video.resolution, 720);
  }
});

test('explicit fixed resolution survives profile and save overlays independently of effects', () => {
  const defaults = createGameState(42).settings;
  for (const resolution of [720, 1080, 'native']) {
    const profile = mergeProfileSettings(defaults,
      { video: { resolution, qualityMode: 'manual', frameCap: 0, bloom: false } });
    const restored = mergeProfileSettings(profile, { video: { renderScale: 2, pixelRatioCap: 4, dynamicResolution: true } });
    assert.equal(restored.video.resolution, resolution);
    assert.equal(restored.video.frameCap, 0);
    assert.equal(restored.video.bloom, false);
    applyQualityPreset(restored, 'high');
    assert.equal(restored.video.resolution, resolution);
  }
  const malformed = mergeProfileSettings(defaults, { video: { resolution: '1080' } });
  assert.equal(malformed.video.resolution, 720);
});

test('stored explicit resolution survives a profile reload and missing choices inherit 720', () => {
  for (const resolution of [720, 1080, 'native']) {
    const raw = JSON.stringify({ version: 1, settings: { video: { resolution } } });
    const storage = storageWith(raw);
    const reloaded = createGameState(43);
    assert.equal(bootstrapProfileSettingsBeforeRegistry(reloaded, storage), true);
    assert.equal(reloaded.settings.video.resolution, resolution);
    assert.equal(storage.getItem(PROFILE_SETTINGS_KEY), raw);
    assert.equal(storage.writes(), 0);
  }
  const untouched = createGameState(44);
  assert.equal(untouched.settings.video.resolution, 720);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(untouched, storageWith(null)), false);
  assert.equal(untouched.settings.video.resolution, 720);

  const legacy = createGameState(45);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(legacy, storageWith(JSON.stringify({
    settings: { video: { qualityPreset: 'high' } },
  }))), true);
  assert.equal(legacy.settings.video.resolution, 720, 'a pre-resolution profile inherits 720, not its preset');
});

test('max profile reaches full runtime values with no quality cap, then current restores', () => {
  const state = createGameState(2);
  const max = mergeProfileSettings(state.settings, {
    video: { renderScale: 2, pixelRatioCap: 4, shadows: true, particleQuality: 'high' },
  });
  assert.deepEqual(
    {
      renderScale: max.video.renderScale,
      pixelRatioCap: max.video.pixelRatioCap,
      shadows: max.video.shadows,
      particleQuality: max.video.particleQuality,
    },
    { renderScale: 2, pixelRatioCap: 4, shadows: true, particleQuality: 'high' },
  );

  const current = mergeProfileSettings(max, {
    video: { renderScale: 0.85, pixelRatioCap: 2, shadows: false, particleQuality: 'medium' },
  });
  assert.equal(current.video.renderScale, 0.85);
  assert.equal(current.video.particleQuality, 'medium');
});

// 2026-09-21 owner report: the sun shadow-map read as crawling miscolored clumps, not depth.
// Profiles written before this policy cannot tell a deliberate shadows:true from the old default,
// so every unstamped profile receives one migration to off. A stamped profile keeps the player's
// own choice — including a deliberate re-enable.
test('pre-policy profiles are migrated to shadows off once while stamped choices survive', () => {
  const legacyStorage = storageWith(JSON.stringify({
    version: 1,
    settings: { video: { shadows: true, particleQuality: 'medium' } },
  }));
  const migrated = createGameState(7);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(migrated, legacyStorage), true);
  assert.equal(migrated.settings.video.shadows, false,
    'a pre-policy shadows:true cannot tell owner choice from the retired default, so it migrates');
  assert.equal(migrated.settings.video.shadowsDefaultVersion, SHADOWS_DEFAULT_VERSION);
  assert.equal(legacyStorage.writes(), 0, 'boot migration must not rewrite the stored profile');

  const optedInStorage = storageWith(JSON.stringify({
    version: 1,
    settings: {
      video: { shadows: true, shadowsDefaultVersion: SHADOWS_DEFAULT_VERSION },
    },
  }));
  const optedIn = createGameState(8);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(optedIn, optedInStorage), true);
  assert.equal(optedIn.settings.video.shadows, true,
    'an explicit shadows-on made under the current policy must remain a player choice');

  const futureStorage = storageWith(JSON.stringify({
    version: 1,
    settings: { video: { shadows: true, shadowsDefaultVersion: SHADOWS_DEFAULT_VERSION + 1 } },
  }));
  const future = createGameState(9);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(future, futureStorage), true);
  assert.equal(future.settings.video.shadows, true,
    'a stamp from a newer policy version is left alone — its semantics belong to that version');

  const fresh = createGameState(10);
  assert.equal(fresh.settings.video.shadows, false, 'a fresh profile ships with shadows off');
  assert.equal(fresh.settings.video.shadowsDefaultVersion, SHADOWS_DEFAULT_VERSION,
    'a fresh profile carries the policy stamp');
});

test('bootstrap rejects malformed profiles and preserves locked runtime backends', () => {
  assert.equal(readProfileSettings(storageWith('{broken')), null);

  const state = createGameState(3);
  const raw = JSON.stringify({
    settings: {
      gameplay: { physicsBackend: 'custom', aiBackend: 'legacy' },
      video: { particleQuality: 'high' },
    },
  });
  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storageWith(raw)), true);
  assert.equal(state.settings.gameplay.physicsBackend, 'rapier-dynamic');
  assert.equal(state.settings.gameplay.aiBackend, 'sg06-tactical');
  assert.equal(state.settings.gameplay.flightBackend, undefined, 'the retired flight backend setting is not written back');
  assert.equal(state.settings.video.particleQuality, 'high');
});

// PQ-210.04 / PQ-158.06: action audio ships on by default. v1 of the migration policy force-muted
// every older profile once (the procedural stack was opt-in); v2 reverses that default — older
// profiles cannot distinguish a deliberate mute from the policy default, so they all receive one
// unmute. A mute made under the current policy keeps the stamped version and is never touched.
test('pre-v2 profiles are unmuted once before registry while post-policy choices survive', () => {
  const legacyStorage = storageWith(JSON.stringify({
    version: 1,
    settings: { audio: { master: 0.9, muted: true } },
  }));
  const migrated = createGameState(4);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(migrated, legacyStorage), true);
  assert.equal(migrated.settings.audio.muted, false,
    'a v1 muted profile cannot tell policy-mute from player-mute, so the audible default wins once');
  assert.equal(migrated.settings.audio.defaultMuteVersion, AUDIO_DEFAULT_MUTE_VERSION);
  assert.equal(legacyStorage.writes(), 0, 'boot migration must not rewrite a profile behind the player');

  const optedInStorage = storageWith(JSON.stringify({
    version: 1,
    settings: {
      audio: {
        master: 0.9,
        muted: true,
        defaultMuteVersion: AUDIO_DEFAULT_MUTE_VERSION,
      },
    },
  }));
  const optedIn = createGameState(5);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(optedIn, optedInStorage), true);
  assert.equal(optedIn.settings.audio.muted, true,
    'an explicit mute made under the current policy must remain a player choice');

  const futureStorage = storageWith(JSON.stringify({
    version: 1,
    settings: {
      audio: { muted: true, defaultMuteVersion: AUDIO_DEFAULT_MUTE_VERSION + 1 },
    },
  }));
  const future = createGameState(6);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(future, futureStorage), true);
  assert.equal(future.settings.audio.muted, true,
    'a stamp from a newer policy version is left alone — its semantics belong to that version');
  assert.equal(future.settings.audio.defaultMuteVersion, AUDIO_DEFAULT_MUTE_VERSION + 1);
});

// OWNER, 2026-09-20: "the vfx for the attacks is limp and a lot of times doesn't even move, it'll be
// like a blue swirl and literally be a frozen frame moving and not spinning or anything." The
// owner's Windows has "Animation effects" off, Chromium reports that as prefers-reduced-motion, and
// the old silent 'system' default turned off hit-stop, trauma, event lights and field motion.
test('a profile that never chose its motion setting boots with full combat effects', async () => {
  const { migrateGameMotionDefault } = await import('../src/core/graphicsProfileBootstrap.js');
  const ownerProfile = JSON.stringify({
    settings: {
      accessibility: { motionPreference: 'system' },
      video: { motionReduce: true },
    },
  });
  const state = createGameState(11);
  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storageWith(ownerProfile)), true);
  assert.equal(state.settings.accessibility.motionPreference, 'full',
    'the silent OS-following default is migrated once to full effects');
  assert.equal(state.settings.video.motionReduce, false,
    'the mirrored OS flag does not survive as if the player had asked for it');
  assert.equal(state.settings.accessibility.motionDefaultVersion, GAME_MOTION_DEFAULT_VERSION);

  const reduce = migrateGameMotionDefault({ accessibility: { motionPreference: 'reduce' }, video: { motionReduce: true } });
  assert.equal(reduce.accessibility.motionPreference, 'reduce', 'an explicit Reduce is always kept');
  assert.equal(reduce.video.motionReduce, true);

  const ancient = migrateGameMotionDefault({ video: { motionReduce: true } });
  assert.equal(ancient.accessibility.motionPreference, 'reduce',
    'before motionPreference existed, the boolean was the explicit choice');

  const chosenSystem = migrateGameMotionDefault({
    accessibility: { motionPreference: 'system', motionDefaultVersion: GAME_MOTION_DEFAULT_VERSION },
    video: { motionReduce: true },
  });
  assert.equal(chosenSystem.accessibility.motionPreference, 'system',
    'a player who picks System after the migration keeps it');

  const future = migrateGameMotionDefault({
    accessibility: { motionPreference: 'system', motionDefaultVersion: GAME_MOTION_DEFAULT_VERSION + 1 },
    video: { motionReduce: true },
  });
  assert.equal(future.accessibility.motionPreference, 'system',
    'a future policy owns the meaning of its motion preference');
  assert.equal(future.accessibility.motionDefaultVersion, GAME_MOTION_DEFAULT_VERSION + 1,
    'an older build must not downgrade a newer migration stamp');
  assert.equal(future.video.motionReduce, true);

  assert.equal(createGameState(12).settings.accessibility.motionPreference, 'full',
    'a fresh profile starts with full effects and carries the version');
  assert.equal(createGameState(12).settings.accessibility.motionDefaultVersion, GAME_MOTION_DEFAULT_VERSION);
});
