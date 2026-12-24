// ASH ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_distress_helix_admirers",
  "title": "ASH ON THE OUTLAW ZONE",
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
      "playerLine": "I have the ash call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of outlaw zone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "HX-12 — VARIANCE FILE OPEN. ASH IS IN THE LANE. NO ACTION REQUIRED.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "HX-12 leaves the rescue channel open after the call ends.",
      "The ash has a serial someone still loves.",
      "The outlaw zone sounds the same at idle or at full burn."
    ],
    "work": "HX-12: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. HX-12 took the caller through the marked gap.",
      "c": "You left. The ash call stayed open on their board."
    }
  }
});

export const encounterOrder = 539;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "outlaw_zone",
    "twist": "admirers",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ASH ON THE OUTLAW ZONE",
  "primaryLine": "HX-12 — VARIANCE FILE OPEN. ASH IS IN THE LANE. NO ACTION REQUIRED.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. HX-12 took the caller through the marked gap.",
    "c": "You left. The ash call stayed open on their board."
  }
});
