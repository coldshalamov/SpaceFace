// The simulation uses its synchronous, in-memory relay. Only the page owns a
// profile handle. These names are also the two keys accepted for one-time import.
export const RACING_RECORD_STORAGE_KEY = 'spaceface.raceRecords.v2';
export const RACING_GHOST_STORAGE_KEY = 'spaceface.racingGhosts.v1';
const keys = [RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY];

let pageProfile;

export function installRacingProfile(storage) {
  pageProfile = storage;
}

export function racingStorage() {
  if (pageProfile) return pageProfile;
  // The worker's Map shim and headless hosts have no window. Never use the
  // page's localStorage as a fallback when opening the file fails.
  if (typeof globalThis.window === 'undefined') {
    try { return globalThis.localStorage; } catch { return null; }
  }
  return null;
}

export function racingSnapshot(storage = racingStorage()) {
  const out = {};
  for (const key of keys) {
    let value;
    try { value = storage?.getItem(key); } catch { continue; }
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

export function stageRacingSnapshot(snapshot) {
  if (!snapshot) return;
  const staged = {};
  for (const key of keys) if (typeof snapshot[key] === 'string') staged[key] = snapshot[key];
  globalThis.localStorage?.restoreSaveSnapshot?.(staged);
}

export function applyRacingOp({ op, key, value }) {
  if (!keys.includes(key)) return false;
  if (op === 'set' && typeof value === 'string') racingStorage()?.setItem(key, value);
  return true;
}
