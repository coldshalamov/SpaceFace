// src/data/swarmStarterProfiles.js — SHIP-TRIAD-1 Swarm-only power table.
//
// Adventure starters stay light. Swarm is a power fantasy arena: this one table scales the
// starter trio toward the Hornet's opening budget without changing their shapes. The multipliers
// apply only when the derived block is built for a player with combatProfile === 'crucible'.
// Hull and shield scale the hull's innate plating/emitter, not purchased flat modules; weapon
// damage scales every fitted mount so later Swarm refits stay inside the same budget.
// A Swarm ship launches almost bare, so `ballastT` brings it to about its Adventure weight (35 / 30 /
// 53 t): the same ship on the Rope and in a crash in both modes. The drive carries it for nothing.

export const SWARM_STARTER_PROFILES = Object.freeze({
  ship_kestrel: Object.freeze({
    hullMult: 2.40,
    shieldMult: 2.80,
    weaponDmgMult: 1.40,
    ballastT: 15,
    note: 'Balanced: the middle gun of the trio inside near-Hornet effective HP.',
  }),
  ship_wasp: Object.freeze({
    hullMult: 2.20,
    shieldMult: 2.00,
    weaponDmgMult: 2.00,
    ballastT: 15,
    note: 'Light: still the fragile hull, buying its budget back in damage.',
  }),
  ship_mule: Object.freeze({
    hullMult: 1.55,
    shieldMult: 1.80,
    weaponDmgMult: 1.00,
    ballastT: 17,
    note: 'Juggernaut: the weakest guns of the trio; its bow and mass are the weapon.',
  }),
});

export function swarmStarterProfileFor(shipId) {
  return SWARM_STARTER_PROFILES[shipId] || null;
}
