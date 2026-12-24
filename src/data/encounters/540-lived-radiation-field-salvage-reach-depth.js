// KETTLE ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_salvage_reach_depth",
  "title": "KETTLE ON THE RADIATION FIELD",
  "factionId": "faction_reach",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SLIP 1"
    },
    {
      "role": "hull_1",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SLIP 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Secure the piece",
      "playerLine": "I will secure the kettle before it hits the lane."
    },
    {
      "id": "b",
      "label": "Mark the owner",
      "playerLine": "Put the last owner on record before anyone cuts metal."
    },
    {
      "id": "c",
      "label": "Leave the wreck",
      "playerLine": "I will not claim it. Leave the kettle at radiation field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "SLIP: The kettle came loose at radiation field. We have not called it scrap.",
    "lines": [
      "Their salvage clamp has one tooth bent toward the wreck.",
      "SLIP tags loose mass before anyone brings a torch.",
      "The kettle has a serial someone still loves.",
      "The radiation field hums at one level. Your throttle is not it."
    ],
    "interstitial": "The wreck still wears paint under the burn. Somebody keeps choosing not to cut there.",
    "work": "SLIP: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Piece secured. The cut starts after the ownership mark.",
      "b": "Owner marked. SLIP kept the saws cold for one shift.",
      "c": "You left it. The kettle remains loose at radiation field."
    }
  }
});

export const encounterOrder = 540;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "radiation_field",
    "twist": "depth",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "KETTLE ON THE RADIATION FIELD",
  "primaryLine": "SLIP: The kettle came loose at radiation field. We have not called it scrap.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Piece secured. The cut starts after the ownership mark.",
    "b": "Owner marked. SLIP kept the saws cold for one shift.",
    "c": "You left it. The kettle remains loose at radiation field."
  }
});
