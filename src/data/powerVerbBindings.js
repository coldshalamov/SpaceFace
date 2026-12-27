// src/data/powerVerbBindings.js — the power-verb binding shape: which of the five powers owns
// each key, and how a saved custom binding under an old verb name still drives its power.
// Pure data and lookup logic — no sim, no bus, no registry. Extracted leafward from
// systems/powerVerbs.js (which re-exports it) so main-thread presentation can resolve power
// keys without evaluating the simulation. The power execution machinery stays in systems.

/** The five power verbs, in rail and number-row order. */
export const POWER_VERBS = Object.freeze(['pull', 'shove', 'pin', 'bomb', 'rig']);

/** World point sampled on the firing edge, if this device supplied one. */
export function powerPressPoint(state, power) {
  const actions = state?.input?.actions;
  const x = actions?.[`${power}AimX`], z = actions?.[`${power}AimZ`];
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const y = actions[`${power}AimY`];
  return Number.isFinite(y) ? { x, y, z } : { x, z };
}

/** Old (internal) action name → the power that now owns its key. */
export const POWER_VERB_ALIASES = Object.freeze({
  deployWell: 'pull',
  deployRepulsor: 'shove',
  chargeDetonate: 'bomb',   // R17: the second press of 4 detonates
  deployMassSeed: 'pin',
  dropBomb: 'bomb',
  chargeThrow: 'bomb',
  toggleClearingCone: 'rig',
  toggleSkimCollector: 'rig',
});

/** Power → the old action names whose saved custom bindings it inherits, in priority order. */
export const POWER_LEGACY_ACTIONS = Object.freeze({
  pull: Object.freeze(['deployWell']),
  shove: Object.freeze(['deployRepulsor']),
  pin: Object.freeze(['deployMassSeed']),
  bomb: Object.freeze(['dropBomb', 'chargeThrow', 'chargeDetonate']),
  rig: Object.freeze(['toggleClearingCone', 'toggleSkimCollector']),
});

/** The power an action name resolves to (itself when it is not an old name). */
export function powerVerbFor(action) {
  return POWER_VERB_ALIASES[action] || action;
}

/**
 * A saved binding table may still hold custom codes under the old names. Return the codes that
 * should drive `power`: the power's own saved entry when it has one; otherwise every old name's
 * saved codes merged in order (a player who moved both the Repulsor and the Detonate keeps both on
 * Shove). An old verb the player explicitly unbound stays a choice: with no custom key left among
 * the merged verbs the power reads unbound (Settings shows it, and a rebind restores it), rather
 * than quietly firing the action they switched off on the scheme default.
 * `undefined` means "nothing saved — use the scheme default".
 */
export function savedCodesForPower(saved, power) {
  if (!saved || typeof saved !== 'object') return undefined;
  const has = (key) => Object.prototype.hasOwnProperty.call(saved, key) && saved[key] != null;
  if (has(power)) return saved[power];
  const legacyNames = POWER_LEGACY_ACTIONS[power] || [];
  let merged;
  for (const legacy of legacyNames) {
    if (!has(legacy)) continue;
    merged = merged || [];
    for (const code of Array.isArray(saved[legacy]) ? saved[legacy] : [saved[legacy]]) {
      if (code && !merged.includes(code)) merged.push(code);
    }
  }
  return merged;
}
