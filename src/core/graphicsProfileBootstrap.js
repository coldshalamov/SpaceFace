// Graphics/profile settings must be visible before createRegistry() selects and initializes
// renderer/VFX systems. The initial profile read leaves stored settings intact. A first launch
// picks its picture when the renderer exposes the GPU, then persists through the settings owner.

import {
  DEFAULT_QUALITY_PRESET, DEFAULT_VIDEO_FRAME_CAP, applyQualityPreset, chooseFirstRunPreset,
  normalizeVideoBrightness, normalizeWorldResolution, qualityModeForVideo,
} from './videoSettingsDefaults.js';
import { migrateSettings } from '../save/settingsMigrations.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
import { applyFirstHourDefaults } from '../data/firstHourProfileKeys.js';

export const PROFILE_SETTINGS_KEY = STORAGE_KEYS.profileKey;
export const MASSLINE_BINDING_PROFILE_SPACE = 'space-v1';
export const MASSLINE_BINDING_PROFILE_LEGACY = 'legacy-f-v1';
export const ONE_SET_OF_KEYS_VERSION = 1;
export const AUDIO_DEFAULT_MUTE_VERSION = 2;
export const GAME_MOTION_DEFAULT_VERSION = 1;
export const SHADOWS_DEFAULT_VERSION = 1;
export const STUNT_MOMENTS_DEFAULT_VERSION = 1;
// Stamp for the Auto frame-cap migration below.
export const AUTO_FRAME_CAP_VERSION = 1;

const LOCKED_GAMEPLAY_KEYS = Object.freeze([
  'physicsBackend',
  'aiBackend',
]);

export function readProfileSettings(storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(PROFILE_SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !isPlainObject(parsed.settings)) return null;
    const migrated = migrateSettings(clonePlain(parsed.settings));
    return migrated ? applyFirstHourDefaults('profile', migrated) : null;
  } catch {
    return null;
  }
}

/**
 * Move an untouched profile to the current defaults. The old Space-primary migration wrote
 * Space/F in that order even for pilots who never edited a key. A lone row with that shape
 * is the old stock override. Keep maps with additional overrides and every other key choice.
 */
// The capture section default: recording flight clips is opt-in everywhere, including
// profiles written before the section existed.
export function migrateCaptureDefaultProfile(settings) {
  if (!isPlainObject(settings)) return settings;
  if (!isPlainObject(settings.capture)) settings.capture = {};
  if (typeof settings.capture.recordFlightClips !== 'boolean') settings.capture.recordFlightClips = false;
  return settings;
}

// One damage-numbers key. The old root `showDamageNumbers` (default true) is read once: only a
// legacy FALSE (the one non-default value) with no gameplay.damageNumbers of its own becomes
// gameplay.damageNumbers:false. The legacy key is then deleted, so it can never veto again.
export function migrateDamageNumbersProfile(settings) {
  if (!isPlainObject(settings)) return settings;
  if (Object.prototype.hasOwnProperty.call(settings, 'showDamageNumbers')) {
    if (settings.showDamageNumbers === false && !isPlainObject(settings.gameplay)) settings.gameplay = {};
    if (settings.showDamageNumbers === false && typeof settings.gameplay.damageNumbers !== 'boolean') settings.gameplay.damageNumbers = false;
    delete settings.showDamageNumbers;
  }
  return settings;
}

export function migrateOneSetOfKeysProfile(settings) {
  if (!isPlainObject(settings)) return settings;
  if (!isPlainObject(settings.controls)) settings.controls = {};
  const controls = settings.controls;
  if (controls.masslineBindingProfile == null || controls.masslineBindingProfile === MASSLINE_BINDING_PROFILE_LEGACY) {
    controls.masslineBindingProfile = MASSLINE_BINDING_PROFILE_SPACE;
  }
  if (typeof controls.oneSetOfKeysVersion === 'number'
    && controls.oneSetOfKeysVersion >= ONE_SET_OF_KEYS_VERSION) return settings;
  const bindings = controls.bindings;
  if (isPlainObject(bindings)) {
    const keys = Object.keys(bindings);
    const tether = bindings.tether;
    if (!keys.length || (keys.length === 1 && Array.isArray(tether)
      && tether.length === 2 && tether[0] === 'Space' && tether[1] === 'KeyF')) {
      controls.bindings = null;
    }
  }
  controls.oneSetOfKeysVersion = ONE_SET_OF_KEYS_VERSION;
  return settings;
}

/**
 * Action audio is on by default (PQ-158.06 landed the minimal combat sound pass; PQ-210.04 makes
 * the demo audible). Version 1 of this policy force-muted every older profile once because the
 * procedural-only stack was opt-in; v2 reverses that default for the same reason — a profile that
 * predates the policy cannot distinguish an intentional mute from the old audible default. The
 * one-time stamp still protects every choice made under the current version: a player who mutes
 * after this migration keeps the current version on their profile and is never touched again.
 * A stamp from a NEWER policy version is left alone — its semantics belong to that version.
 */
export function migrateDefaultMutedAudioProfile(settings) {
  if (!isPlainObject(settings)) return settings;
  if (!isPlainObject(settings.audio)) settings.audio = {};
  const stamp = settings.audio.defaultMuteVersion;
  if (typeof stamp !== 'number' || stamp < AUDIO_DEFAULT_MUTE_VERSION) {
    settings.audio.muted = false;
    settings.audio.defaultMuteVersion = AUDIO_DEFAULT_MUTE_VERSION;
  }
  return settings;
}

/**
 * Motion effects default to FULL; the operating-system hint is an explicit opt-in.
 *
 * 'system' used to be the silent default, and Chromium reports prefers-reduced-motion whenever
 * Windows "Animation effects" is off — a tweak many players make so their desktop feels snappier,
 * with no vestibular need at all. On those machines the game stripped hit-stop, camera trauma, FOV
 * punch, muzzle and impact lights, heat haze, projectile shimmer and the turning of force fields
 * without the player ever touching a setting: combat read as limp, and a Well was a frozen swirl
 * sliding across the screen. No profile written before this version could have chosen 'system'
 * knowingly, so those receive one migration to 'full'. An explicit Reduce is always kept, and a
 * later explicit pick of System carries the current version and remains the player's choice.
 */
export function migrateGameMotionDefault(settings) {
  if (!isPlainObject(settings)) return settings;
  if (!isPlainObject(settings.accessibility)) settings.accessibility = {};
  const access = settings.accessibility;
  if (typeof access.motionDefaultVersion === 'number'
    && access.motionDefaultVersion >= GAME_MOTION_DEFAULT_VERSION) return settings;
  const video = isPlainObject(settings.video) ? settings.video : null;
  // Profiles older than motionPreference carried only the effective boolean, and there a true was
  // an explicit player choice. Alongside 'system' the same boolean is only the mirrored OS hint.
  const explicitReduce = access.motionPreference === 'reduce'
    || (access.motionPreference == null && !!(video && video.motionReduce === true));
  access.motionPreference = explicitReduce ? 'reduce' : 'full';
  if (video) video.motionReduce = explicitReduce;
  access.motionDefaultVersion = GAME_MOTION_DEFAULT_VERSION;
  return settings;
}

/**
 * Sun shadow-maps default OFF. The live shadow pass renders a single low-res directional map
 * over the local table neighbourhood; at that texel density it read as crawling miscolored
 * clumps on hulls rather than depth (owner report, 2026-09-21). Grounding is carried by the
 * pooled contact shadow and the four-light rig, so the default picture drops the depth pass.
 * Profiles written before this policy cannot distinguish a deliberate shadows:true from the old
 * default, so they all receive one migration to off — the Settings toggle (and the Quality
 * preset) remains live-applied for anyone who wants the extra pass, and a stamp from a NEWER
 * policy version is left alone.
 */
export function migrateDefaultShadowsProfile(settings) {
  if (!isPlainObject(settings)) return settings;
  if (!isPlainObject(settings.video)) settings.video = {};
  const video = settings.video;
  const stamp = video.shadowsDefaultVersion;
  if (typeof stamp !== 'number' || stamp < SHADOWS_DEFAULT_VERSION) {
    video.shadows = false;
    video.shadowsDefaultVersion = SHADOWS_DEFAULT_VERSION;
  }
  return settings;
}

/**
 * The automatic High performance posture used to write its own 30 fps cap into settings.video.
 * Stored in a profile or a save, that 30 reads as the player's explicit choice and pins the game
 * at 30 past the Auto cadence governor (30 or 60, whichever the frame holds). Nothing automatic
 * stores a cap any more; a 30 left behind by the old code (Auto policy, High performance posture,
 * no stamp) is cleared once, here, on every path that restores settings. After the stamp a 30 is
 * the player's own and is kept.
 */
export function migrateAutoFrameCap(incomingVideo, mergedVideo) {
  if (!isPlainObject(mergedVideo)) return mergedVideo;
  const stamped = isPlainObject(incomingVideo) && typeof incomingVideo.autoFrameCapVersion === 'number'
    && incomingVideo.autoFrameCapVersion >= AUTO_FRAME_CAP_VERSION;
  if (!stamped && isPlainObject(incomingVideo) && Number(incomingVideo.frameCap) === 30
      && incomingVideo.qualityPreset === 'low' && qualityModeForVideo(incomingVideo) === 'auto') {
    mergedVideo.frameCap = 0;
  }
  mergedVideo.autoFrameCapVersion = AUTO_FRAME_CAP_VERSION;
  return mergedVideo;
}

export function mergeProfileSettings(baseSettings, profileSettings) {
  const base = isPlainObject(baseSettings) ? baseSettings : {};
  const merged = mergePlain(base, isPlainObject(profileSettings) ? profileSettings : {});

  // A saved keyboard map is atomic. Merging its keys would keep another slot's overrides
  // or restore an old stock key that the higher-precedence profile already migrated away.
  const incomingControls = profileSettings?.controls;
  if (isPlainObject(incomingControls) && Object.hasOwn(incomingControls, 'bindings')) {
    merged.controls.bindings = clonePlain(incomingControls.bindings);
  }
  // A pad chord map is the same kind of whole-device choice. Unioning the old
  // world and the profile can give an old action priority over the new chord.
  if (isPlainObject(incomingControls?.gamepad) && Object.hasOwn(incomingControls.gamepad, 'bindings')) {
    merged.controls.gamepad.bindings = clonePlain(incomingControls.gamepad.bindings);
  }

  const incomingVideo = profileSettings?.video;
  if (isPlainObject(merged.video)) {
    migrateAutoFrameCap(incomingVideo, merged.video);
    // A legacy Auto profile carries the effects it last used. Pin those effects. Its old
    // default cap of 0 used the retired GPU policy; named caps and manual 0 are player choices.
    if (isPlainObject(incomingVideo) && !Object.hasOwn(incomingVideo, 'resolution') && merged.video.frameCap === 0
      && qualityModeForVideo({ ...incomingVideo, frameCap: undefined }) === 'auto') {
      merged.video.frameCap = DEFAULT_VIDEO_FRAME_CAP;
    }
    // Brightness is a player multiplier introduced after older profiles were written. Absent
    // inherits the neutral default; malformed hand edits are clamped to the shipped range.
    merged.video.brightness = normalizeVideoBrightness(merged.video.brightness);
    merged.video.qualityMode = 'manual';
    merged.video.resolution = normalizeWorldResolution(merged.video.resolution);
  }

  if (!isPlainObject(merged.gameplay)) merged.gameplay = {};
  const baseGameplay = isPlainObject(base.gameplay) ? base.gameplay : {};
  const incomingGameplay = profileSettings?.gameplay;
  const stuntSource = isPlainObject(incomingGameplay) && Object.hasOwn(incomingGameplay, 'stuntMoments')
    ? incomingGameplay : baseGameplay;
  const stuntVersion = stuntSource.stuntMomentsDefaultVersion;
  // Read the stamp from the same layer as the option, before it can inherit the fresh defaults.
  const cinematicChosen = stuntSource.stuntMoments === 'cinematic'
    && Number.isSafeInteger(stuntVersion) && stuntVersion >= STUNT_MOMENTS_DEFAULT_VERSION;
  merged.gameplay.stuntMoments = cinematicChosen ? 'cinematic' : 'flow';
  if (!Number.isSafeInteger(merged.gameplay.stuntMomentsDefaultVersion)
    || merged.gameplay.stuntMomentsDefaultVersion < STUNT_MOMENTS_DEFAULT_VERSION) {
    merged.gameplay.stuntMomentsDefaultVersion = STUNT_MOMENTS_DEFAULT_VERSION;
  }
  // Runtime backend selection is a build contract, not a player-profile choice. Preserve the
  // createGameState defaults even if a hand-edited/legacy profile contains these keys.
  for (const key of LOCKED_GAMEPLAY_KEYS) {
    if (Object.prototype.hasOwnProperty.call(baseGameplay, key)) merged.gameplay[key] = baseGameplay[key];
  }
  // The heavy-fight slow motion was retired with combat pace: an old profile or save still carries
  // its switch, and it is dropped on read so it can never come back through a later merge.
  if (isPlainObject(merged.accessibility)) delete merged.accessibility.slowMotionInHeavyFights;
  // Owner 12-11: the pointer never steers the ship. Helm Assist is deleted, not just
  // re-defaulted — a stored 'helm-assist' (from any old profile or save) always reads as
  // Pilot here, with no one-time flag that could strand it.
  if (isPlainObject(merged.gameplay) && merged.gameplay.controlScheme === 'helm-assist') {
    merged.gameplay.controlScheme = 'pilot';
  }
  if (isPlainObject(merged.gameplay)) merged.gameplay.controlSchemeV3 = true;
  return merged;
}

export function bootstrapProfileSettingsBeforeRegistry(state, storage = globalThis.localStorage) {
  if (!state || !isPlainObject(state.settings)) return false;
  const stored = readProfileSettings(storage);
  const profile = migrateDamageNumbersProfile(migrateCaptureDefaultProfile(migrateOneSetOfKeysProfile(
    migrateDefaultShadowsProfile(migrateGameMotionDefault(migrateDefaultMutedAudioProfile(stored)))),
  ));
  if (!profile) return false;
  state.settings = mergeProfileSettings(state.settings, profile);
  return true;
}

function hasStoredVideoProfile(storage) {
  const video = readProfileSettings(storage)?.video;
  // Legacy profiles may have chosen individual effects without naming a preset.
  return isPlainObject(video) && Object.keys(video).length > 0;
}

/** Finish loading the first-run picture as soon as the production GL context is available. */
export function applyFirstRunGraphicsPreset(state, gpuInfo, storage = globalThis.localStorage, nav = globalThis.navigator, win = globalThis.window) {
  const video = state?.settings?.video;
  if (!video || video.firstRunPresetChosen === true || hasStoredVideoProfile(storage)) return false;
  if (video.qualityPreset && video.qualityPreset !== DEFAULT_QUALITY_PRESET) return false;
  // A touch laptop still uses its GPU tier. On phones a dense display is also a
  // fill-rate cost, and WebKit may withhold the memory hint entirely.
  const phone = win?.matchMedia?.('(pointer: coarse)')?.matches
    && (nav?.maxTouchPoints > 0 || 'ontouchstart' in win)
    && Math.min(win.innerWidth, win.innerHeight) <= 600;
  const preset = phone
    ? (gpuInfo?.software || !(nav?.deviceMemory >= 6) || win.devicePixelRatio > 2.5 ? 'low' : 'medium')
    : chooseFirstRunPreset(gpuInfo, nav?.hardwareConcurrency, nav?.deviceMemory);
  applyQualityPreset(state.settings, preset);
  video.firstRunPresetChosen = true;
  return true;
}

/** Persist the initial pick through the ordinary settings event once the save owner is listening. */
export function publishChosenGraphicsProfile(state, bus, {
  storage = globalThis.localStorage, saveOwner, videoBeforeFirstRunChoice, onProfileRestored,
} = {}) {
  const video = state?.settings?.video;
  if (video?.firstRunPresetChosen !== true && video?.qualityPreset !== 'phone') return false;
  if (hasStoredVideoProfile(storage)) {
    if (videoBeforeFirstRunChoice) {
      state.settings.video = videoBeforeFirstRunChoice;
      bootstrapProfileSettingsBeforeRegistry(state, storage);
      onProfileRestored?.(state.settings);
    }
    return false;
  }
  // The worker relays restored storage before this event. A fresh default must never win a
  // timestamp comparison against an existing profile that is still being fetched.
  if (saveOwner?.isSharedStoreSyncPending?.() || saveOwner?.isSharedStoreMirrorHealthy?.() === false) {
    const off = bus.on('save:store-synced', ({ ok, error } = {}) => {
      if (!ok || error) return;
      off();
      publishChosenGraphicsProfile(state, bus, { storage, videoBeforeFirstRunChoice, onProfileRestored });
    });
    return false;
  }
  const key = video.firstRunPresetChosen === true ? 'firstRunPresetChosen' : 'qualityPreset';
  bus?.emit?.('settings:changed', { section: 'video', key, value: video[key] });
  return true;
}

function mergePlain(base, patch) {
  const out = clonePlain(base);
  for (const key of Object.keys(patch)) {
    if (isUnsafeKey(key)) continue;
    const value = patch[key];
    if (isPlainObject(value)) {
      out[key] = mergePlain(isPlainObject(out[key]) ? out[key] : {}, value);
    } else {
      out[key] = clonePlain(value);
    }
  }
  return out;
}

function clonePlain(value) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (Array.isArray(value)) return value.map(clonePlain);
  if (!isPlainObject(value)) return undefined;
  const out = {};
  for (const key of Object.keys(value)) {
    if (isUnsafeKey(key)) continue;
    const cloned = clonePlain(value[key]);
    if (cloned !== undefined) out[key] = cloned;
  }
  return out;
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isUnsafeKey(key) {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}
