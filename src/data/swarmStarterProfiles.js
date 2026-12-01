// src/data/swarmStarterProfiles.js — SHIP-TRIAD-1 Swarm-only power table.
//
// Adventure starters stay light. Swarm is a power fantasy arena: this one table scales the
// starter trio toward the Hornet's opening budget without changing their shapes. The multipliers
// apply only when the derived block is built for a player with combatProfile === 'crucible'.
// Hull and shield scale the hull's innate plating/emitter, not purchased flat modules; weapon
// damage scales every fitted mount so later Swarm refits stay inside the same budget.

export const SWARM_STARTER_PROFILES = Object.freeze({
  ship_kestrel: Object.freeze({
    hullMult: 1.70,
    shieldMult: 1.50,
    weaponDmgMult: 1.05,
    note: 'Balanced: near-Hornet effective HP and near-Hornet damage.',
  }),
  ship_wasp: Object.freeze({
    hullMult: 2.20,
    shieldMult: 2.00,
    weaponDmgMult: 1.35,
    note: 'Light: still the fragile hull, buying its budget back in damage.',
  }),
  ship_mule: Object.freeze({
    hullMult: 1.15,
    shieldMult: 2.00,
    weaponDmgMult: 0.85,
    note: 'Juggernaut: the wall of the trio, paying damage for effective HP.',
  }),
});

export function swarmStarterProfileFor(shipId) {
  return SWARM_STARTER_PROFILES[shipId] || null;
}
