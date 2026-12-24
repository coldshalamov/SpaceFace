// BELL ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_colony_claim_mule_trader_named",
  "title": "BELL ON THE COLONY",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "MOSS 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "MOSS 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Park the bell beside the receiver",
      "playerLine": "I set the bell inside twenty of your receiver hull and hold it dead slow for the count."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, MOSS — send the relief to Colony; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, MOSS — my hull is leaving Colony."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "BELL",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "MOSS: The bell sits inside our claim at Colony. Keep your cutter out. — BELL ON THE COLONY.",
    "silentBeats": 4,
    "work": "MOSS: Tow the bell over — a hundred-twenty of drag — and park it inside twenty of the receiver, under two for a four-count. — BELL ON THE COLONY.",
    "physical": {
      "isToll": false,
      "grantA": 42,
      "chargeB": 24,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "latched"
        },
        {
          "kind": "displaced",
          "dist": 120
        },
        {
          "kind": "released"
        },
        {
          "kind": "parked",
          "at": "hull_0",
          "dist": 20,
          "maxSpeed": 2,
          "holdS": 4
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
        "a": "MOSS: Time ran out on the work ask — BELL ON THE COLONY. Nothing owed either way — the lane forgets it.",
        "b": "MOSS: The 24 cr stays spent — the relief still runs on your credit at Colony; the close-in just never came — BELL ON THE COLONY.",
        "c": "MOSS: Time ran out on the work ask — BELL ON THE COLONY. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 411;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "colony",
    "twist": "named",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BELL ON THE COLONY",
  "primaryLine": "MOSS: The bell sits inside our claim at Colony. Keep your cutter out.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The bell sits parked inside twenty of the receiver at Colony, delivered dead slow. — BELL ON THE COLONY.",
    "b": "24 cr funded the relief call — MOSS sends the shift at Colony on your credit. — BELL ON THE COLONY.",
    "c": "You left Colony. The work stayed with the crew that owned it. — BELL ON THE COLONY."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "park_tight",
    "hasProp": true
  }
});
