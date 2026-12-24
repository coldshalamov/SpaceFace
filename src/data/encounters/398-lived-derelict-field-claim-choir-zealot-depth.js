// SATCHEL ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_claim_choir_zealot_depth",
  "title": "SATCHEL ON THE DERELICT FIELD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Mark the boundary",
      "playerLine": "I will mark the satchel face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the satchel inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "CANTOR: The satchel sits inside our claim at derelict field. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "CANTOR counts a boundary by the gaps between markers.",
      "The satchel has a serial someone still loves.",
      "Nobody in derelict field looks up for engine noise."
    ],
    "work": "CANTOR: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. CANTOR added one pin where the line bends.",
      "c": "You left. The satchel face remains under their claim."
    }
  }
});

export const encounterOrder = 398;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "derelict_field",
    "twist": "depth",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SATCHEL ON THE DERELICT FIELD",
  "primaryLine": "CANTOR: The satchel sits inside our claim at derelict field. Keep your cutter out.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. CANTOR added one pin where the line bends.",
    "c": "You left. The satchel face remains under their claim."
  }
});
