// CAN ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_refinery_approach_trade_none_follow_on",
  "title": "CAN ON THE REFINERY APPROACH",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BUOY 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BUOY 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Relay the can past both hulls",
      "playerLine": "I carry the can past your hull, then the far one — in that order — and let go dead slow."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 18 cr, then close in slow",
      "playerLine": "Take 18 cr, BUOY — send the relief to Refinery Approach; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, BUOY — my hull is leaving Refinery Approach."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "CAN",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "BUOY: The can is the whole lot. Refinery Approach has room to bargain. — CAN ON THE REFINERY APPROACH.",
    "silentBeats": 4,
    "work": "BUOY: Carry the can a hundred-twenty on the line — inside sixty of our hull first, then inside sixty of the far hull, in that order. Let go under five, held a two-count. — CAN ON THE REFINERY APPROACH.",
    "physical": {
      "isToll": false,
      "grantA": 36,
      "chargeB": 18,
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
          "kind": "near",
          "subject": "prop",
          "of": "hull_0",
          "dist": 60
        },
        {
          "kind": "near",
          "subject": "prop",
          "of": "hull_1",
          "dist": 60
        },
        {
          "kind": "released"
        },
        {
          "kind": "settled",
          "maxSpeed": 5,
          "holdS": 2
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
        "a": "BUOY: Time ran out on the work ask — CAN ON THE REFINERY APPROACH. Nothing owed either way — the lane forgets it.",
        "b": "BUOY: The 18 cr stays spent — the relief still runs on your credit at Refinery Approach; the close-in just never came — CAN ON THE REFINERY APPROACH.",
        "c": "BUOY: Time ran out on the work ask — CAN ON THE REFINERY APPROACH. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 409;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "refinery_approach",
    "twist": "follow_on",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CAN ON THE REFINERY APPROACH",
  "primaryLine": "BUOY: The can is the whole lot. Refinery Approach has room to bargain.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The can passed both hulls in order and rests loose at Refinery Approach. — CAN ON THE REFINERY APPROACH.",
    "b": "18 cr funded the relief call — BUOY sends the shift at Refinery Approach on your credit. — CAN ON THE REFINERY APPROACH.",
    "c": "You left Refinery Approach. The work stayed with the crew that owned it. — CAN ON THE REFINERY APPROACH."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "relay",
    "hasProp": true
  }
});
