// CASKET ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_patrol_corridor_salvage_fulfillment_none",
  "title": "CASKET ON THE PATROL CORRIDOR",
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
      "label": "Relay the casket past both hulls",
      "playerLine": "I carry the casket past your hull, then the far one — in that order — and let go dead slow."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, DISPATCH — send the relief to Patrol Corridor; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, DISPATCH — my hull is leaving Patrol Corridor."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "CASKET",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "DISPATCH: The casket came loose at Patrol Corridor. We have not called it scrap. — CASKET ON THE PATROL CORRIDOR.",
    "silentBeats": 4,
    "work": "DISPATCH: Carry the casket a hundred-twenty on the line — inside sixty of our hull first, then inside sixty of the far hull, in that order. Let go under five, held a two-count. — CASKET ON THE PATROL CORRIDOR.",
    "physical": {
      "isToll": false,
      "grantA": 54,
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
        "a": "DISPATCH: Time ran out on the work ask — CASKET ON THE PATROL CORRIDOR. Nothing owed either way — the lane forgets it.",
        "b": "DISPATCH: The 24 cr stays spent — the relief still runs on your credit at Patrol Corridor; the close-in just never came — CASKET ON THE PATROL CORRIDOR.",
        "c": "DISPATCH: Time ran out on the work ask — CASKET ON THE PATROL CORRIDOR. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 421;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "patrol_corridor",
    "twist": "none",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CASKET ON THE PATROL CORRIDOR",
  "primaryLine": "DISPATCH: The casket came loose at Patrol Corridor. We have not called it scrap.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The casket passed both hulls in order and rests loose at Patrol Corridor. — CASKET ON THE PATROL CORRIDOR.",
    "b": "24 cr funded the relief call — DISPATCH sends the shift at Patrol Corridor on your credit. — CASKET ON THE PATROL CORRIDOR.",
    "c": "You left Patrol Corridor. The work stayed with the crew that owned it. — CASKET ON THE PATROL CORRIDOR."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "relay",
    "hasProp": true
  }
});
