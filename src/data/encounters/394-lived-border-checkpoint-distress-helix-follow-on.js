// GASKET ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_distress_helix_follow_on",
  "title": "GASKET ON THE BORDER CHECKPOINT",
  "factionId": "faction_helix",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": 0,
      "dz": 0,
      "scanLabel": "HX-12 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": -150,
      "dz": 90,
      "scanLabel": "HX-12 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the call",
      "playerLine": "I have the gasket call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of border checkpoint."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "HX-12 — VARIANCE FILE OPEN. GASKET IS IN THE LANE. NO ACTION REQUIRED.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "HX-12 leaves the rescue channel open after the call ends.",
      "The gasket has a serial someone still loves.",
      "The border checkpoint hums at one level. Your throttle is not it."
    ],
    "work": "HX-12: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. HX-12 took the caller through the marked gap.",
      "c": "You left. The gasket call stayed open on their board."
    }
  }
});

export const encounterOrder = 394;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "border_checkpoint",
    "twist": "follow_on",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GASKET ON THE BORDER CHECKPOINT",
  "primaryLine": "HX-12 — VARIANCE FILE OPEN. GASKET IS IN THE LANE. NO ACTION REQUIRED.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. HX-12 took the caller through the marked gap.",
    "c": "You left. The gasket call stayed open on their board."
  }
});
