// SLOT ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Belt Outpost card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';
import { stationLine } from '../communityPersonality.js';

const spec = livedSpec({
  "id": "lived_mining_belt_hunt_mts_literalized",
  "title": "SLOT ON THE MINING BELT",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Track the mark",
      "playerLine": "I’ll follow the slot trail, slow, outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send the last bearing before the manifest went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "Not my hunt. Keep my berth minutes clean."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "SLOT",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "DESK: The slot’s trail crosses the belt. Stay outside it; the Board is counting.",
    "lines": [
      "The search grid has a gap where the assay skiff stopped transmitting.",
      "DESK reads each empty square like a berth minute nobody can charge.",
      "The slot was weighed, tagged, and logged as delivered.",
      stationLine('station_beltout', 0) || 'The belt counts its hunters by the gaps they leave.'
    ],
    "work": "DESK: Holding. The scope is honest; the manifest is optimistic.",
    "spoken": {
      "a": "Mark tracked. Your bearing put the trail back on the books.",
      "b": "Bearing shared. DESK kept the lead and lent you the copy.",
      "c": "You left. The slot keeps crossing the belt, delivered on paper."
    }
  }
});

export const encounterOrder = 564;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "mining_belt",
    "twist": "literalized",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLOT ON THE MINING BELT",
  "primaryLine": "DESK: The slot’s trail crosses the belt. Stay outside it; the Board is counting.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. DESK kept the original search lead.",
    "c": "You left. The slot trail kept crossing mining belt."
  }
});
