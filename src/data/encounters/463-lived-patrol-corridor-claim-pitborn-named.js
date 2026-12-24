// VISOR ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_claim_pitborn_named",
  "title": "VISOR ON THE PATROL CORRIDOR",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Mark the boundary",
      "playerLine": "I will mark the visor face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the visor inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "PIT: The visor sits inside our claim at patrol corridor. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "PIT counts a boundary by the gaps between markers.",
      "The visor has a serial someone still loves.",
      "Full burn changes the distance, not how patrol corridor sounds."
    ],
    "work": "PIT: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. PIT added one pin where the line bends.",
      "c": "You left. The visor face remains under their claim."
    }
  }
});

export const encounterOrder = 463;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "patrol_corridor",
    "twist": "named",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VISOR ON THE PATROL CORRIDOR",
  "primaryLine": "PIT: The visor sits inside our claim at patrol corridor. Keep your cutter out.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. PIT added one pin where the line bends.",
    "c": "You left. The visor face remains under their claim."
  }
});
