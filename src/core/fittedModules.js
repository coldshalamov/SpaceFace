import { MODULES } from '../data/modules.js';
import { WEAPONS } from '../data/weapons.js';

const MODULE_BY_ID = new Map(
  [...MODULES, ...WEAPONS].map((moduleDef) => [moduleDef.id, moduleDef]),
);

function getLivePlayerFittings(state) {
  const playerEntity = state?.entities?.get?.(state?.playerId);
  const fittings = playerEntity?.data?.fittings;
  return Array.isArray(fittings) ? fittings : [];
}

export function fittedModuleIds(state) {
  return getLivePlayerFittings(state).filter(
    (defId) => typeof defId === 'string' && MODULE_BY_ID.has(defId),
  );
}

export function fittedModuleDefs(state) {
  return fittedModuleIds(state).map((defId) => MODULE_BY_ID.get(defId));
}

export function hasFittedModule(state, defId) {
  if (typeof defId !== 'string' || !MODULE_BY_ID.has(defId)) return false;
  return getLivePlayerFittings(state).includes(defId);
}

// Test the live hull directly. A fitted flag can change during a grant or a refit.
export function hasFittedModuleFlag(state, key) {
  for (const id of getLivePlayerFittings(state)) {
    if (MODULE_BY_ID.get(id)?.mods?.[key] === true) return true;
  }
  return false;
}

export function maxFittedModuleMod(state, key, fallback = 0) {
  let found = false;
  let maximum = -Infinity;
  for (const id of getLivePlayerFittings(state)) {
    const value = MODULE_BY_ID.get(id)?.mods?.[key];
    if (!Number.isFinite(value)) continue;
    found = true;
    maximum = Math.max(maximum, value);
  }
  return found ? maximum : fallback;
}

// Mask and filter fittings use the strongest reduction, with 1 as neutral.
export function fittedReductionMultiplier(state, key) {
  let mult = 1;
  for (const id of getLivePlayerFittings(state)) {
    const value = MODULE_BY_ID.get(id)?.mods?.[key];
    if (Number.isFinite(value) && value > 0 && value < mult) mult = value;
  }
  return mult;
}

export function sumFittedModuleMod(state, key) {
  let total = 0;
  for (const id of getLivePlayerFittings(state)) {
    const value = MODULE_BY_ID.get(id)?.mods?.[key];
    if (Number.isFinite(value)) total += value;
  }
  return total;
}
