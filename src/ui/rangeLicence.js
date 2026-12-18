import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
import { readPageProfileItem, writePageProfileItem } from '../save/store/saveFileStore.js';

export const RANGE_LICENCE_KEY = STORAGE_KEYS.pageKeys.rangeLicence;
export const RANGE_LICENCE_MEDALS = Object.freeze(['Unlicensed', 'Bronze', 'Silver', 'Gold']);

export function normalizeRangeLicence(raw) {
  const out = { version: 1, rungs: {} };
  for (const [id, row] of Object.entries(raw?.rungs || {}).slice(0, 96)) {
    if (!/^[a-z0-9_-]{1,80}$/.test(id) || !(row?.bestS > 0) || !Number.isFinite(row.bestS)) continue;
    out.rungs[id] = { bestS: row.bestS, medal: Math.max(1, Math.min(3, Math.floor(row.medal) || 1)) };
  }
  return out;
}

export function readRangeLicence(storage) {
  try { return normalizeRangeLicence(JSON.parse(readPageProfileItem(RANGE_LICENCE_KEY, storage) || 'null')); }
  catch { return normalizeRangeLicence(null); }
}

export function awardRangeLicence(profile, id, elapsedS, targetS = 30) {
  const next = normalizeRangeLicence(profile);
  if (!(elapsedS > 0) || !Number.isFinite(elapsedS) || !/^[a-z0-9_-]{1,80}$/.test(id)) return next;
  const medal = elapsedS <= targetS ? 3 : elapsedS <= targetS * 2 ? 2 : 1;
  const old = next.rungs[id];
  next.rungs[id] = { bestS: old ? Math.min(old.bestS, elapsedS) : elapsedS,
    medal: Math.max(old?.medal || 0, medal) };
  return next;
}

export function storeRangeLicence(profile, storage) {
  const normalized = normalizeRangeLicence(profile);
  try { writePageProfileItem(RANGE_LICENCE_KEY, JSON.stringify(normalized), storage); } catch { /* optional local record */ }
  return normalized;
}

export function rangeMedalLabel(profile, id) {
  return RANGE_LICENCE_MEDALS[profile?.rungs?.[id]?.medal || 0];
}
