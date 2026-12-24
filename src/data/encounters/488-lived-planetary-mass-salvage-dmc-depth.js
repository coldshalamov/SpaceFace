// SATCHEL ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_salvage_dmc_depth",
  "title": "SATCHEL ON THE PLANETARY MASS",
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
      "label": "Secure the piece",
      "playerLine": "I will secure the satchel before it hits the lane."
    },
    {
      "id": "b",
      "label": "Mark the owner",
      "playerLine": "Put the last owner on record before anyone cuts metal."
    },
    {
      "id": "c",
      "label": "Leave the wreck",
      "playerLine": "I will not claim it. Leave the satchel at planetary mass."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "FOREMAN: The satchel came loose at planetary mass. We have not called it scrap.",
    "lines": [
      "Their salvage clamp has one tooth bent toward the wreck.",
      "FOREMAN tags loose mass before anyone brings a torch.",
      "The satchel has a serial someone still loves.",
      "The planetary mass hums at one level. Your throttle is not it."
    ],
    "work": "FOREMAN: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Piece secured. The cut starts after the ownership mark.",
      "b": "Owner marked. FOREMAN kept the saws cold for one shift.",
      "c": "You left it. The satchel remains loose at planetary mass."
    }
  }
});

export const encounterOrder = 488;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "planetary_mass",
    "twist": "depth",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SATCHEL ON THE PLANETARY MASS",
  "primaryLine": "FOREMAN: The satchel came loose at planetary mass. We have not called it scrap.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Piece secured. The cut starts after the ownership mark.",
    "b": "Owner marked. FOREMAN kept the saws cold for one shift.",
    "c": "You left it. The satchel remains loose at planetary mass."
  }
});
