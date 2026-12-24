// WINCH ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_claim_choir_logic",
  "title": "WINCH ON THE PLANETARY MASS",
  "factionId": "faction_choir",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Mark the boundary",
      "playerLine": "I will mark the winch face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the winch inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CANTOR: The winch sits inside our claim at planetary mass. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "CANTOR counts a boundary by the gaps between markers.",
      "The winch has a serial someone still loves.",
      "Full burn changes the distance, not how planetary mass sounds."
    ],
    "work": "CANTOR: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. CANTOR added one pin where the line bends.",
      "c": "You left. The winch face remains under their claim."
    }
  }
});

export const encounterOrder = 530;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "planetary_mass",
    "twist": "logic",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "WINCH ON THE PLANETARY MASS",
  "primaryLine": "CANTOR: The winch sits inside our claim at planetary mass. Keep your cutter out.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. CANTOR added one pin where the line bends.",
    "c": "You left. The winch face remains under their claim."
  }
});
