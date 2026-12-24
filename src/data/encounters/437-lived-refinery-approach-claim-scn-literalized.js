// PUCK ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_claim_scn_literalized",
  "title": "PUCK ON THE REFINERY APPROACH",
  "factionId": "faction_scn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CLERK 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CLERK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Mark the boundary",
      "playerLine": "I will mark the puck face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the puck inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "CLERK: The puck sits inside our claim at refinery approach. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "CLERK counts a boundary by the gaps between markers.",
      "The puck has a serial someone still loves.",
      "Full burn changes the distance, not how refinery approach sounds."
    ],
    "work": "CLERK: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. CLERK added one pin where the line bends.",
      "c": "You left. The puck face remains under their claim."
    }
  }
});

export const encounterOrder = 437;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "refinery_approach",
    "twist": "literalized",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PUCK ON THE REFINERY APPROACH",
  "primaryLine": "CLERK: The puck sits inside our claim at refinery approach. Keep your cutter out.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. CLERK added one pin where the line bends.",
    "c": "You left. The puck face remains under their claim."
  }
});
