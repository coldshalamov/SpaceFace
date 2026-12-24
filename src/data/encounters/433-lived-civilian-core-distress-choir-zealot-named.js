// VISOR ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_distress_choir_zealot_named",
  "title": "VISOR ON THE CIVILIAN CORE",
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
      "label": "Answer the call",
      "playerLine": "I have the visor call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of civilian core."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CANTOR: A distress call names the visor near civilian core. Answer or stand clear.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "CANTOR leaves the rescue channel open after the call ends.",
      "The visor has a serial someone still loves.",
      "Full burn changes the distance, not how civilian core sounds."
    ],
    "interstitial": "Someone on the civilian band is already praying for the caller by count, not by name.",
    "work": "CANTOR: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. CANTOR took the caller through the marked gap.",
      "c": "You left. The visor call stayed open on their board."
    }
  }
});

export const encounterOrder = 433;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "civilian_core",
    "twist": "named",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VISOR ON THE CIVILIAN CORE",
  "primaryLine": "CANTOR: A distress call names the visor near civilian core. Answer or stand clear.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. CANTOR took the caller through the marked gap.",
    "c": "You left. The visor call stayed open on their board."
  }
});
