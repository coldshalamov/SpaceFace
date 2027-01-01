// settings save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { POWER_VERBS, savedCodesForPower } from '../../data/powerVerbBindings.js';
import { clonePlain, sanitizeRestoredSettings } from '../sanitize.js';
import { mergeProfileSettings, migrateCaptureDefaultProfile, migrateDamageNumbersProfile, migrateDefaultMutedAudioProfile, migrateDefaultShadowsProfile, migrateGameMotionDefault, migrateOneSetOfKeysProfile } from '../../core/graphicsProfileBootstrap.js';
import { stampIronmanLatch } from '../ironmanChoice.js';
export function serializeSettings(save) {
    // H15: runtimeProfile is a build-time/runtime selection, not save state.
    // Exclude it so a legacy save cannot relabel a production runtime (or vice versa).
    const settings = clonePlain(save.state.settings);
    if (settings && settings.gameplay && Object.prototype.hasOwnProperty.call(settings.gameplay, 'runtimeProfile')) {
      delete settings.gameplay.runtimeProfile;
    }
    // ?friendHold=1 belongs to one launch: a save made during the trial must not turn it on later.
    delete settings?.gameplay?.friendHoldLaunch;
    stampIronmanLatch(settings, save.state && save.state.simTime);
    return settings;
  }

export function restoreSettings(save, d) {
    if (!d) return;
    // Deep-merge so new nested defaults absent from an old save survive (forward-compat).
    const saveSettings = migrateDefaultShadowsProfile(migrateGameMotionDefault(migrateDefaultMutedAudioProfile(
      migrateDamageNumbersProfile(migrateCaptureDefaultProfile(migrateOneSetOfKeysProfile(clonePlain(d)))),
    )));
    let restored = sanitizeRestoredSettings(mergeProfileSettings(save.state.settings, saveSettings));
    const profile = migrateDefaultShadowsProfile(migrateGameMotionDefault(migrateDefaultMutedAudioProfile(
      migrateDamageNumbersProfile(migrateCaptureDefaultProfile(migrateOneSetOfKeysProfile(save._readProfileSettings()))),
    )));
    if (profile) {
      restored = sanitizeRestoredSettings(mergeProfileSettings(restored, profile));
      // FB-005: rumble level is profile-scoped and never persisted inside a save slot. The
      // profile merge normally wins outright; when the profile predates the setting, the save's
      // copy must not leak through either — the shipped default stands.
      const profileHaptics = profile.accessibility && profile.accessibility.haptics;
      if (profileHaptics !== 'off' && profileHaptics !== 'low' && profileHaptics !== 'full'
        && restored.accessibility) {
        restored.accessibility.haptics = 'full';
      }
    }
    // The flight resolver and the settings editor must see the same migrated
    // seats. In particular [] is an explicit unbind, not a request for an alias.
    for (const map of [restored.controls.bindings, restored.controls.gamepad.bindings]) {
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      for (const verb of POWER_VERBS) {
        if (Object.hasOwn(map, verb)) continue;
        const inherited = savedCodesForPower(map, verb);
        if (inherited !== undefined) map[verb] = inherited;
      }
    }
    save.state.settings = restored;
    // Under the whole-sim lane, state.settings is main-owned and NOT mirrored:
    // this wholesale restore must be replayed main-side or the facade answers
    // stale reads. `settings:restored` bridges worker→main (clone the merge —
    // live objects never cross the lane).
    if (save.bus && typeof save.bus.emit === 'function') {
      try { save.bus.emit('settings:restored', { settings: clonePlain(restored) }); } catch (e) {}
    }
  }
