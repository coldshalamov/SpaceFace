// DENT ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_salvage_fulfillment_follow_on",
  "title": "DENT ON THE DERELICT FIELD",
  "factionId": "faction_fulfillment",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DISPATCH 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DISPATCH 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Secure the piece",
      "playerLine": "I will secure the dent before it hits the lane."
    },
    {
      "id": "b",
      "label": "Mark the owner",
      "playerLine": "Put the last owner on record before anyone cuts metal."
    },
    {
      "id": "c",
      "label": "Leave the wreck",
      "playerLine": "I will not claim it. Leave the dent at derelict field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "DISPATCH: The dent came loose at derelict field. We have not called it scrap.",
    "lines": [
      "Their salvage clamp has one tooth bent toward the wreck.",
      "DISPATCH tags loose mass before anyone brings a torch.",
      "The dent has a serial someone still loves.",
      "The derelict field hums at one level. Your throttle is not it."
    ],
    "interstitial": "DISPATCH counts the hulks aloud, and skips the same one every time.",
    "work": "DISPATCH: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Piece secured. The cut starts after the ownership mark.",
      "b": "Owner marked. DISPATCH kept the saws cold for one shift.",
      "c": "You left it. The dent remains loose at derelict field."
    }
  }
});

export const encounterOrder = 566;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "derelict_field",
    "twist": "follow_on",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "DENT ON THE DERELICT FIELD",
  "primaryLine": "DISPATCH: The dent came loose at derelict field. We have not called it scrap.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Piece secured. The cut starts after the ownership mark.",
    "b": "Owner marked. DISPATCH kept the saws cold for one shift.",
    "c": "You left it. The dent remains loose at derelict field."
  }
});
