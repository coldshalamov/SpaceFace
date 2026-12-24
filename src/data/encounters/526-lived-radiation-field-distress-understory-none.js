// LAMP ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_distress_understory_none",
  "title": "LAMP ON THE RADIATION FIELD",
  "factionId": "faction_understory",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SABLE 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SABLE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the call",
      "playerLine": "I have the lamp call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of radiation field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "SABLE: A distress call names the lamp near radiation field. Answer or stand clear.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "SABLE leaves the rescue channel open after the call ends.",
      "The lamp has a serial someone still loves.",
      "The noise in radiation field was running before your drive."
    ],
    "work": "SABLE: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. SABLE took the caller through the marked gap.",
      "c": "You left. The lamp call stayed open on their board."
    }
  }
});

export const encounterOrder = 526;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "radiation_field",
    "twist": "none",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "LAMP ON THE RADIATION FIELD",
  "primaryLine": "SABLE: A distress call names the lamp near radiation field. Answer or stand clear.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. SABLE took the caller through the marked gap.",
    "c": "You left. The lamp call stayed open on their board."
  }
});
