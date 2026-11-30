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
    // correct mass answer remains visibly decisive.
    archetypes: ['wasp_swarmer'],
    size: [2, 3],
    doctrine: 'scavenger',
    formation: 'wedge',
    terrain: 'lee',
  },
  bark: 'first_haul_ambush_tele',
  motive: 'sealed_freight_opportunism',
  engagementTrigger: 'lane_shadow_spring',
});
