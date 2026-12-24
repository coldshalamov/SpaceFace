// FILTER ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Ceres Refinery card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_distress_dmc_logic",
  "title": "FILTER ON THE DERELICT FIELD",
  "factionId": "faction_dmc",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": 0,
      "dz": 0,
      "scanLabel": "FOREMAN 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": -150,
      "dz": 90,
      "scanLabel": "FOREMAN 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the call",
      "playerLine": "I have the filter call. Send its last graded bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I’ll hold a lamp off the caller’s approach. Lamps are free."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I can’t answer. File my hull clear of the field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "FOREMAN: Distress call off the field names a filter. Answer, or the Board files it.",
    "lines": [
      "The distress tone repeats on the same damaged second, shift-stamped and patient.",
      "FOREMAN leaves the rescue channel open. Open channels are how the belt grieves.",
      "The filter was sold twice. Both buyers signed. Neither surfaced.",
      "The Board logs the call beside the tonnage, in the same tidy hand."
    ],
    "work": "FOREMAN: Holding. Rescue keeps the shift; the shift keeps the books.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving, and the Board stamped it received.",
      "b": "Lamp held. FOREMAN walked the caller through the gap, line by line.",
      "c": "You left. The filter call stayed open, filed under pending, patiently."
    }
  }
});

export const encounterOrder = 552;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "derelict_field",
    "twist": "logic",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "FILTER ON THE DERELICT FIELD",
  "primaryLine": "FOREMAN: Distress call off the field names a filter. Answer, or the Board files it.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. FOREMAN took the caller through the marked gap.",
    "c": "You left. The filter call stayed open on their board."
  }
});
