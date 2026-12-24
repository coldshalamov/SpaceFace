// SLOT ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_distress_patrol_lawman_none",
  "title": "SLOT ON THE PLANETARY MASS",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "WARD 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the call",
      "playerLine": "I have the slot call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of planetary mass."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "WARD: A distress call names the slot near planetary mass. Answer or stand clear.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "WARD leaves the rescue channel open after the call ends.",
      "The slot has a serial someone still loves.",
      "The planetary mass hums at one level. Your throttle is not it."
    ],
    "work": "WARD: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. WARD took the caller through the marked gap.",
      "c": "You left. The slot call stayed open on their board."
    }
  }
});

export const encounterOrder = 474;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "planetary_mass",
    "twist": "none",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLOT ON THE PLANETARY MASS",
  "primaryLine": "WARD: A distress call names the slot near planetary mass. Answer or stand clear.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. WARD took the caller through the marked gap.",
    "c": "You left. The slot call stayed open on their board."
  }
});
