// Two raiders working open drift. The cadence governor calls them in lawless space when no other
// fight can start; the planner never schedules them (no zones, no weight).
import { deepFreeze, defineEncounter } from './catalog.js';

export const encounterOrder = 1501;
export const trigger = deepFreeze({
  id: 'drift_raiders',
  tier: 'minor',
  deck: 'combat',
  weight: 0,
  zoneTypes: [],
  script: 'ambush',
  pressureCost: 30,
  cooldownS: 300,
  proximity: true,
  gates: { maxSecurity: 0.5 },
});

export default defineEncounter(trigger, {
  shape: { situation: 'ambush', place: trigger.zoneTypes, twist: 'none', actor: 'faction_reach' },
  factionId: 'faction_reach',
  context: 'encounter',
  title: 'DRIFT RAIDERS',
  motive: 'cargo_raid',
  engagementTrigger: 'player_in_range',
  squad: {
    archetypes: ['reaver_pirate', 'corsair_raider'],
    size: [2, 2],
    doctrine: 'scavenger',
    formation: 'wedge',
  },
  bark: 'ambush_tele',
});
