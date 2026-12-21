// Only a raid on an existing yard can request this fight.
import { deepFreeze, defineEncounter } from './catalog.js';

export const encounterOrder = 1500;
export const trigger = deepFreeze({
  id: 'yard_knock_knock',
  tier: 'minor',
  deck: 'combat',
  weight: 0,
  zoneTypes: [],
  script: 'yardRaid',
  pressureCost: 0,
  cooldownS: 600,
  proximity: false,
  gates: {},
});

const lost = 'Jumpers got in. Ledger has it.';
export default defineEncounter(trigger, {
  shape: { situation: 'claim', place: trigger.zoneTypes, twist: 'none', actor: 'faction_reach' },
  factionId: 'faction_reach',
  context: 'encounter',
  title: 'KNOCK KNOCK',
  motive: 'raid_player_yard',
  engagementTrigger: 'yard_raid_arrival',
  squad: {
    anchorArchetype: 'reaver_pirate',
    archetypes: ['wasp_swarmer'],
    size: [4, 4],
    doctrine: 'scavenger',
    formation: 'wedge',
  },
  receipts: {
    defended: 'Rock held. Their wrecks are yours.',
    retreated: lost,
    timeout: lost,
    partial: lost,
    destroyed: lost,
  },
});
