// Supported save-schema window. Set at each Play release to cover the saves the owner
// may still hold: Play 2026-12-14 wrote CURRENT_VERSION 32 and the owner's older
// Helios Kestrel flight is v26. Advancing the floor retires the pre-window migration
// steps and their fixtures; any save below the floor is refused cleanly as
// older_version ("Older version, can't be continued") and never half-loaded.
import { CURRENT_VERSION } from '../data/saveVersion.js';

export const OLDEST_SUPPORTED_SAVE_VERSION = 26;
export const NEWEST_SUPPORTED_SAVE_VERSION = CURRENT_VERSION;
export const SUPPORTED_SAVE_WINDOW = Object.freeze({
  oldest: OLDEST_SUPPORTED_SAVE_VERSION,
  newest: NEWEST_SUPPORTED_SAVE_VERSION,
});

export function isSaveVersionSupported(version) {
  return Number.isInteger(version)
    && version >= OLDEST_SUPPORTED_SAVE_VERSION
    && version <= NEWEST_SUPPORTED_SAVE_VERSION;
}
