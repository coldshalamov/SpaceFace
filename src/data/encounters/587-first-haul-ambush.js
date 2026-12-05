// 587 — first haul ambush. The first Ice Volatiles lane is the first place a new pilot carries
// sealed fragile freight through open space, so the trap is small, readable, and physical: two or
// three lightweight Reach hulls waiting in the lane shadow where loose rock is already part of the
// picture. It is authored-only (never a random sector-day draw) and the Helios-Ceres lane requests
// it at the dead beacon segment.
import { deepFreeze, defineEncounter } from './catalog.js';

export const encounterOrder = 587;
export const trigger = deepFreeze({
  id: 'first_haul_ambush',
  tier: 'minor',
  deck: 'combat',
  weight: 1,
  zoneTypes: ['ambush_lane'],
  script: 'ambush',
  pressureCost: 20,
  cooldownS: 86400,
  proximity: true,
  gates: { externalOnly: true, sectorIds: ['sector_helios_prime'] },
  title: 'First Haul Ambush',
});

export default defineEncounter(trigger, {
  shape: {
    situation: 'ambush',
    place: trigger.zoneTypes,
    twist: 'none',
    actor: 'faction_reach',
  },
  factionId: 'faction_reach',
  context: 'encounter',
  squad: {
    // Only throw-class hulls: every attacker is itself ammunition for the lesson. No heavy anchor,
    // no detonator, no reinforcement package — the starter hull can survive mistakes while the
    // correct mass answer remains visibly decisive. Three or four attackers keep the road's lesson
    // readable (R19: a few distinct kinds, not a crowd) while still reading as a pack.
    archetypes: ['wasp_swarmer'],
    size: [3, 4],
    doctrine: 'scavenger',
    formation: 'wedge',
    terrain: 'lee',
  },
  bark: 'first_haul_ambush_tele',
  motive: 'sealed_freight_opportunism',
  engagementTrigger: 'lane_shadow_spring',
  // The road teaches the throw: the lane shadow's loose rock is the ammunition the run sheet
  // promises. terrainAnchors arms the field rocks already there and fills any shortfall with
  // light throwable bodies (mass 220, the same weight as the opening lesson rock). The cover
  // monoliths stay cover: only rocks at or below maxRadius are armed as ammunition.
  teaching: {
    armLooseRocksWithinWU: 250,
    armLooseRocksMaxRadius: 18,
    throwableRocks: { min: 3, radiusWU: 220, size: [8, 10], mass: 220 },
  },
  // The lane clears two ways: every Wasp down, or the last of them tumbled and driven off
  // (encounterScripts' massline rout). The ambush family's "Reach pack destroyed" was a lie on
  // the second, which is the one the lesson teaches, so the first haul says only what is true
  // of both. 'escaped' keeps the family line ("they wait for slower prey").
  receipts: {
    cleared: 'AMBUSH BROKEN — no Wasp is left fighting.',
  },
});
