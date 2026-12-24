// SPAR ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_nebula_fog_archive_fulfillment_literalized",
  "title": "SPAR ON THE NEBULA FOG",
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
      "label": "Make the round trip between hulls",
      "playerLine": "Ours, theirs, ours again — three separate ring entries logged at Nebula Fog."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 18 cr, then close in slow",
      "playerLine": "Take 18 cr, DISPATCH — send the relief to Nebula Fog; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, DISPATCH — my hull is leaving Nebula Fog."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "hail": "DISPATCH: The spar carries a name at Nebula Fog. Read it without adding one. — SPAR ON THE NEBULA FOG.",
    "silentBeats": 4,
    "work": "DISPATCH: Ours, theirs, ours again. Three separate seventy-ring entries — the record needs the round trip. — SPAR ON THE NEBULA FOG.",
    "physical": {
      "isToll": false,
      "grantA": 24,
      "chargeB": 18,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "visit",
          "of": "hull_0"
        },
        {
          "kind": "visit",
          "of": "hull_1"
        },
        {
          "kind": "visit",
          "of": "hull_0"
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
        "a": "DISPATCH: Time ran out on the work ask — SPAR ON THE NEBULA FOG. Nothing owed either way — the lane forgets it.",
        "b": "DISPATCH: The 18 cr stays spent — the relief still runs on your credit at Nebula Fog; the close-in just never came — SPAR ON THE NEBULA FOG.",
        "c": "DISPATCH: Time ran out on the work ask — SPAR ON THE NEBULA FOG. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 415;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "nebula_fog",
    "twist": "literalized",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SPAR ON THE NEBULA FOG",
  "primaryLine": "DISPATCH: The spar carries a name at Nebula Fog. Read it without adding one.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The round trip is logged — three separate ring entries at Nebula Fog. — SPAR ON THE NEBULA FOG.",
    "b": "18 cr funded the relief call — DISPATCH sends the shift at Nebula Fog on your credit. — SPAR ON THE NEBULA FOG.",
    "c": "You left Nebula Fog. The work stayed with the crew that owned it. — SPAR ON THE NEBULA FOG."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "visit_aba",
    "hasProp": false
  }
});
