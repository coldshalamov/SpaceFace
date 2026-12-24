// LAMP ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_ambush_lane_claim_mule_trader_none",
  "title": "LAMP ON THE AMBUSH LANE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "MOSS 1"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Mark the boundary",
      "playerLine": "I will mark the lamp face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the lamp inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "MOSS: The lamp sits inside our claim at ambush lane. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "MOSS counts a boundary by the gaps between markers.",
      "The lamp has a serial someone still loves.",
      "The ambush lane sounds the same at idle or at full burn."
    ],
    "work": "MOSS: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. MOSS added one pin where the line bends.",
      "c": "You left. The lamp face remains under their claim."
    }
  }
});

export const encounterOrder = 556;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "ambush_lane",
    "twist": "none",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "LAMP ON THE AMBUSH LANE",
  "primaryLine": "MOSS: The lamp sits inside our claim at ambush lane. Keep your cutter out.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. MOSS added one pin where the line bends.",
    "c": "You left. The lamp face remains under their claim."
  }
});
