// SLED ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_colony_anomaly_free_logic",
  "title": "SLED ON THE COLONY",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Circle to the far side of the hull",
      "playerLine": "I cross a hundred-twenty of your flank to the far side, inside the band at Colony."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 30 cr, then close in slow",
      "playerLine": "Take 30 cr, NELL — send the relief to Colony; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, NELL — my hull is leaving Colony."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "hail": "NELL: The sled signal repeats from Colony. Do not answer its second voice. — SLED ON THE COLONY.",
    "silentBeats": 4,
    "work": "NELL: Circle us — start one side, cross a hundred-twenty through to the other, between a hundred and a hundred-sixty of us. — SLED ON THE COLONY.",
    "physical": {
      "isToll": false,
      "grantA": 48,
      "chargeB": 30,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "oppositeSides",
          "of": "hull_0",
          "min": 100,
          "max": 160,
          "travel": 120
        }
      ],
      "bSteps": [
        {
          "kind": "meet",
          "of": "hull_0",
          "dist": 60,
          "maxSpeed": 5,
          "holdS": 2
        }
      ],
      "timeout": {
        "a": "NELL: Time ran out on the work ask — SLED ON THE COLONY. Nothing owed either way — the lane forgets it.",
        "b": "NELL: The 30 cr stays spent — the relief still runs on your credit at Colony; the close-in just never came — SLED ON THE COLONY.",
        "c": "NELL: Time ran out on the work ask — SLED ON THE COLONY. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 425;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "colony",
    "twist": "logic",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLED ON THE COLONY",
  "primaryLine": "NELL: The sled signal repeats from Colony. Do not answer its second voice.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You crossed to the hull's far side inside the band at Colony. — SLED ON THE COLONY.",
    "b": "30 cr funded the relief call — NELL sends the shift at Colony on your credit. — SLED ON THE COLONY.",
    "c": "You left Colony. The work stayed with the crew that owned it. — SLED ON THE COLONY."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "sides",
    "hasProp": false
  }
});
