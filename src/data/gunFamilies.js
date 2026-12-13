// src/data/gunFamilies.js – OVH-08a: the §3.1 gun-curve families as data.
// Design authority: design/overhaul/03_COMBAT.md §3.1 (ruling R5: every gun trades damage for
// kick; kick = momentum delivered per second of fire). Every weapon id in src/data/weapons.js is
// mapped to an authored family by its stats and its own sentence; the bands are the §3.1
// "starting target vs a Wasp (16 t) at mid range" column as numbers, for a bench to measure
// against (scripts/bench-gun-curve.mjs). This file is pure data — it tunes nothing.

import { INERTIAL_SHUNT_TUNING } from './combatDefs.js';
import { WEAPON_IDENTITIES } from './vfxProfiles.js';
import { EMERGENT_TUNING } from './emergentPrimitives.js';

/** The screen-depth unit FEEL_CONTRACT B5 prices shove displacement in: the visible chase-camera
 * depth. Canonical value is combatDefs' INERTIAL_SHUNT_TUNING.screenDepthWu ("FEEL_CONTRACT B3:
 * one screen is 126 WU") — one owner, no second number. */
export const SCREEN_DEPTH_WU = INERTIAL_SHUNT_TUNING.screenDepthWu;

/** The §3.1 families, with D6's close-range flame family after thermal beams. */
export const GUN_FAMILIES = Object.freeze([
  'hose', 'pew', 'burn', 'flame', 'needle', 'thump', 'boom', 'trick',
]);

// Each band's `kick` clause names the metric the §3.1 sentence actually prices:
//   displacementDepthAtEnd          — Hose: "moves it ≤ 0.1 screen depth" over the kill window.
//   displacementDepthPerS           — Pew/Burn: displacement per second of fire, in depths.
//   singleHitDisplacement2SDepth    — Thump: "one hit sends it ≥ 1 depth in 2 s" (FEEL_CONTRACT B5).
// A "~" target is widened ±50 % into a band; families §3.1 leaves unnumbered (Boom "scatters a
// pack", Trick "see §10 the Tumbler") carry null clauses — measured, never banded.
export const GUN_FAMILY_BANDS = Object.freeze({
  hose: Object.freeze({
    family: 'hose',
    source: 'design/overhaul/03_COMBAT.md §3.1 row Hose',
    ttk: Object.freeze({ min: null, max: 1.0 }),
    shotsToKill: null,
    kick: Object.freeze({ metric: 'displacementDepthAtEnd', min: null, max: 0.1 }),
    note: 'kills in ≤ 1.0 s of fire; moves it ≤ 0.1 screen depth',
  }),
  pew: Object.freeze({
    family: 'pew',
    source: 'design/overhaul/03_COMBAT.md §3.1 row Pew',
    ttk: Object.freeze({ min: 1.5, max: 2.0 }),
    shotsToKill: null,
    kick: Object.freeze({ metric: 'displacementDepthPerS', min: 0.15, max: 0.45 }),
    note: 'kills in 1.5–2.0 s; walks it back ~0.3 depth per second (~ widened ±50 %)',
  }),
  burn: Object.freeze({
    family: 'burn',
    source: 'design/overhaul/03_COMBAT.md §3.1 row Burn',
    ttk: Object.freeze({ min: 1.0, max: 2.0 }),
    shotsToKill: null,
    kick: Object.freeze({ metric: 'displacementDepthPerS', min: null, max: 0.1 }),
    note: 'kills in ~1.5 s (±0.5 s); none — it melts (kick ceiling as Hose’s ~none)',
  }),
  flame: Object.freeze({
    family: 'flame',
    source: 'docs/pro-status-fire-pr.md D6',
    ttk: null,
    shotsToKill: null,
    kick: null,
    note: 'a short-range cone applies burning; direct DPS times range sits between the small autocannon and pulse laser',
  }),
  needle: Object.freeze({
    family: 'needle',
    source: 'design/overhaul/03_COMBAT.md §3.1 row Needle',
    ttk: null,
    shotsToKill: Object.freeze({ max: 1 }),
    kick: null,
    note: 'one shot kills it and passes through two more; through-and-pin has no §3.1 displacement number',
  }),
  thump: Object.freeze({
    family: 'thump',
    source: 'design/overhaul/03_COMBAT.md §3.1 row Thump (FEEL_CONTRACT B5)',
    ttk: Object.freeze({ min: 3.0, max: null }),
    shotsToKill: null,
    kick: Object.freeze({ metric: 'singleHitDisplacement2SDepth', min: 1.0, max: null }),
    note: 'by bullet alone ≥ 3 s; one hit sends it ≥ 1 depth in 2 s',
  }),
  boom: Object.freeze({
    family: 'boom',
    source: 'design/overhaul/03_COMBAT.md §3.1 row Boom',
    ttk: null,
    shotsToKill: null,
    kick: null,
    note: '"scatters a pack" — §3.1 gives Boom no per-Wasp number; measured, not banded',
  }),
  trick: Object.freeze({
    family: 'trick',
    source: 'design/overhaul/03_COMBAT.md §3.1 row Trick → §10 the Tumbler',
    ttk: null,
    shotsToKill: null,
    kick: null,
    note: 'none or little damage, special — measured, not banded',
  }),
});

// The mapping is authored in the canonical weapon identity table (src/data/vfxProfiles.js
// WEAPON_IDENTITIES) and projected here so consumers of GUN_FAMILY_BY_WEAPON_ID / gunFamilyOf
// read the one table without keeping a duplicate weapon copy.
// test/ovh-08a-gun-families.test.mjs keeps this table in lockstep with WEAPONS.
export const GUN_FAMILY_BY_WEAPON_ID = Object.freeze(
  Object.fromEntries(
    Object.values(WEAPON_IDENTITIES).map((row) => [row.id, row.gunFamily]),
  ),
);

/** Family for a weapon id, or null — the single read helper consumers should use. */
export function gunFamilyOf(weaponId) {
  return GUN_FAMILY_BY_WEAPON_ID[weaponId] || null;
}

// Ruling 2026-11-20 (the owner: "the cannon gun that wallops them… and it's free to blast at
// asteroids to knock them into enemies"). A kick gun pushes a loose rock by the rock's SIZE CLASS,
// not by a fixed momentum (asteroid mass grows with the cube of the radius, so one number either
// did nothing to a mid rock or launched a pebble at 1000 wu/s). `rockKickDv` on the gun is the
// speed one hit gives a MID rock; the class scales it:
//   small  (radius <= 14 wu, a ship's size or less): flies like a thrown body  ×1.6
//   mid    (<= 26 wu): kills a light hull it meets, travels a screen or more    ×1
//   large  (<= 45 wu): shrugs but drifts                                       ×0.2
//   huge   (> 45 wu): does not move                                            ×0
export const ROCK_SIZE_CLASS = Object.freeze([
  Object.freeze({ id: 'small', maxRadius: 14, scale: 1.6 }),
  Object.freeze({ id: 'mid', maxRadius: 26, scale: 1 }),
  Object.freeze({ id: 'large', maxRadius: 45, scale: 0.2 }),
  Object.freeze({ id: 'huge', maxRadius: Infinity, scale: 0 }),
]);
export function rockSizeClass(radius) {
  const r = Number.isFinite(radius) ? radius : 0;
  return ROCK_SIZE_CLASS.find((c) => r <= c.maxRadius) || ROCK_SIZE_CLASS[ROCK_SIZE_CLASS.length - 1];
}
/** Speed (wu/s) one hit of this gun gives a rock of this radius, or null when the gun pushes no rock. */
export function rockKickSpeed(def, radius) {
  const base = def && Number(def.rockKickDv);
  if (!(base > 0)) return null;
  return base * rockSizeClass(radius).scale;
}

// Owner polish list: the shop shows rate, punch, reach and kick, plus how long the gun fires
// before it overheats. One pure read the shop screen and the draft cards can share. Heat pacing
// mirrors src/systems/weapons.js (player dissipation runs 15 % hot). `sustainS` is null for a
// gun that never overheats when held (the reason is `sustainReason`).
const PLAYER_HEAT_PACING = 1.15;
export const GUN_FAMILY_LABELS = Object.freeze({
  hose: 'Stream',
  pew: 'Pulse',
  burn: 'Thermal',
  flame: 'Flame',
  needle: 'Piercer',
  thump: 'Impact',
  boom: 'Ordnance',
  trick: 'Special',
});

/**
 * Plain-English shop figures for a weapon def: what it actually does, in words a pilot
 * reads in two seconds. Returns null for anything that is not a valid weapon.
 */
export function formatWeaponShopFigures(def) {
  if (!def || typeof def !== 'object' || typeof def.id !== 'string'
    || (!Number.isFinite(def.dmg) && def.continuous !== true)) return null;
  const figs = weaponShopFigures(def);
  if (!figs) return null;
  const continuous = def.continuous === true;
  const rateText = figs.rate != null ? `${figs.rate}/s` : 'Beam';
  // A gun whose shot carries no damage of its own never prints a broken-looking "0 dmg": a
  // split charge (the detonator) prints its blast as fragments × each fragment's hit, both read
  // from the numbers the weapon fires with ('7 × 2 dmg blast'), a heavy slug (the mass driver)
  // hurts by the impact it throws, and a tagging tool says it does none.
  const fragments = Number(def.emergentSplit && def.emergentSplit.count) || 0;
  const punchText = continuous ? `${Math.round(figs.dps)}/s`
    : figs.punch > 0 ? `${Math.round(figs.punch)} dmg`
      : fragments > 0 ? `${fragments} × ${EMERGENT_TUNING.shrapnelDamage} dmg blast`
        : figs.kick >= 400 ? 'Impact damage' : 'No direct damage';
  const reachText = `${Math.round(figs.reach)} m`;
  const kickText = figs.kick >= 400 ? 'Heavy kick' : figs.kick >= 80 ? 'Med kick' : figs.kick > 0 ? 'Light kick' : 'No kick';
  // "Cool" read as a temperature beside "Med kick"; this says the fact a buyer sorts by.
  const sustainText = figs.sustainS != null ? `${figs.sustainS}s burst` : 'No overheat';
  return Object.freeze({
    family: figs.family,
    familyLabel: GUN_FAMILY_LABELS[figs.family] || figs.family,
    rateText,
    punchText,
    reachText,
    kickText,
    sustainText,
    summary: `${rateText} · ${punchText} · ${reachText} · ${kickText} · ${sustainText}`,
  });
}

export function weaponShopFigures(def) {
  if (!def || typeof def !== 'object') return null;
  const n = (v) => (Number.isFinite(v) ? v : 0);
  const rof = n(def.rof);
  const continuous = def.continuous === true;
  const rate = continuous ? null : rof;
  const punch = n(def.dmg);
  const dps = continuous ? punch : n(def.dps) || punch * rof;
  const reach = n(def.range);
  const kick = n(def.impulsePerHit);
  const heatMax = n(def.heatMax);
  const heatIn = continuous ? n(def.heatPerSec) : n(def.heatPerShot) * rof;
  const heatOut = n(def.heatDissip) * PLAYER_HEAT_PACING;
  let sustainS = null;
  let sustainReason = null;
  if (!(heatMax > 0) || !(heatIn > 0)) sustainReason = 'no heat';
  else if (heatIn <= heatOut) sustainReason = 'cools faster than it heats';
  else sustainS = Math.round((heatMax / (heatIn - heatOut)) * 10) / 10;
  return Object.freeze({
    family: gunFamilyOf(def.id), rate, punch, dps: Math.round(dps * 10) / 10, reach, kick, sustainS, sustainReason,
  });
}
