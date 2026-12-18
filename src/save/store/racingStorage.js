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

export function isRacingStorageKey(key) {
  return keys.includes(key);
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

// Stage the page's current racing rows in the worker. Every worker change carries the
// snapshot it was computed from so the page can apply only the changed records and never
// resurrect a ghost deleted on the page since prewarm.
export function stageRacingSnapshot(snapshot, publish) {
  if (!snapshot) return null;
  const staged = {};
  const base = {};
  for (const key of keys) {
    if (typeof snapshot[key] === 'string') {
      staged[key] = snapshot[key];
      base[key] = snapshot[key];
    }
  }
  profile = {
    getItem: key => staged[key] ?? null,
    setItem(key, value) {
      if (!keys.includes(key) || typeof value !== 'string' || value === staged[key]) return;
      staged[key] = value;
      publish?.(key, value, base[key] ?? null);
    },
    flush: () => Promise.resolve({ ok: true }),
  };
  return profile;
}

export function applyRacingOp(op) {
  if (!op || !keys.includes(op.key)) return false;
  if (op.op !== 'set' || typeof op.value !== 'string') return true;
  const target = racingStorage();
  if (typeof target?.applyRacingOp === 'function') target.applyRacingOp(op);
  else target?.setItem?.(op.key, op.value);
  return true;
}
