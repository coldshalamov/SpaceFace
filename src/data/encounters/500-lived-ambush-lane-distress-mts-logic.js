// WINCH ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_ambush_lane_distress_mts_logic",
  "title": "WINCH ON THE AMBUSH LANE",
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
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the call",
      "playerLine": "I have the winch call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of ambush lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "DESK: A distress call names the winch near ambush lane. Answer or stand clear.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "DESK leaves the rescue channel open after the call ends.",
      "The winch has a serial someone still loves.",
      "Full burn changes the distance, not how ambush lane sounds."
    ],
    "work": "DESK: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. DESK took the caller through the marked gap.",
      "c": "You left. The winch call stayed open on their board."
    }
  }
});

export const encounterOrder = 500;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "ambush_lane",
    "twist": "logic",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "WINCH ON THE AMBUSH LANE",
  "primaryLine": "DESK: A distress call names the winch near ambush lane. Answer or stand clear.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. DESK took the caller through the marked gap.",
    "c": "You left. The winch call stayed open on their board."
  }
});
