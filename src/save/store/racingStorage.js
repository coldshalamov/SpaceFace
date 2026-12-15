// The worker keeps only the two race fields. The page owns the SFS profile.
export const RACING_RECORD_STORAGE_KEY = 'spaceface.raceRecords.v2';
export const RACING_GHOST_STORAGE_KEY = 'spaceface.racingGhosts.v1';
const keys = [RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY];

let profile;

export function installRacingProfile(storage) {
  profile = storage;
}

export function racingStorage() {
  return profile ?? null;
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

export function stageRacingSnapshot(snapshot, publish) {
  if (!snapshot) return;
  const staged = {};
  for (const key of keys) if (typeof snapshot[key] === 'string') staged[key] = snapshot[key];
  profile = {
    getItem: key => staged[key] ?? null,
    setItem(key, value) {
      if (!keys.includes(key) || typeof value !== 'string' || value === staged[key]) return;
      staged[key] = value;
      publish?.(key, value);
    },
  };
}

export function applyRacingOp({ op, key, value }) {
  if (!keys.includes(key)) return false;
  if (op === 'set' && typeof value === 'string') racingStorage()?.setItem(key, value);
  return true;
}
