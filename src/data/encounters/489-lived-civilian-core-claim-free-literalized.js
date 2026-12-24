// RIBBON ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_claim_free_literalized",
  "title": "RIBBON ON THE CIVILIAN CORE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Mark the boundary",
      "playerLine": "I will mark the ribbon face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the ribbon inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "NELL: The ribbon sits inside our claim at civilian core. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "NELL counts a boundary by the gaps between markers.",
      "The ribbon has a serial someone still loves.",
      "The noise in civilian core was running before your drive."
    ],
    "work": "NELL: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. NELL added one pin where the line bends.",
      "c": "You left. The ribbon face remains under their claim."
    }
  }
});

export const encounterOrder = 489;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "civilian_core",
    "twist": "literalized",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "RIBBON ON THE CIVILIAN CORE",
  "primaryLine": "NELL: The ribbon sits inside our claim at civilian core. Keep your cutter out.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. NELL added one pin where the line bends.",
    "c": "You left. The ribbon face remains under their claim."
  }
});
