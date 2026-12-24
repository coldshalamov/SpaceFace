// CONE ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_outlaw_zone_yard_choir_zealot_admirers",
  "title": "CONE ON THE OUTLAW ZONE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Park the cone beside the receiver",
      "playerLine": "I set the cone inside twenty of your receiver hull and hold it dead slow for the count."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, CANTOR — send the relief to Outlaw Zone; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, CANTOR — my hull is leaving Outlaw Zone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "CONE",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "CANTOR: The cone needs a hand at Outlaw Zone. The shift is already short. — CONE ON THE OUTLAW ZONE.",
    "silentBeats": 4,
    "work": "CANTOR: Tow the cone over — a hundred-twenty of drag — and park it inside twenty of the receiver, under two for a four-count. — CONE ON THE OUTLAW ZONE.",
    "physical": {
      "isToll": false,
      "grantA": 48,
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
        "a": "CANTOR: Time ran out on the work ask — CONE ON THE OUTLAW ZONE. Nothing owed either way — the lane forgets it.",
        "b": "CANTOR: The 24 cr stays spent — the relief still runs on your credit at Outlaw Zone; the close-in just never came — CONE ON THE OUTLAW ZONE.",
        "c": "CANTOR: Time ran out on the work ask — CONE ON THE OUTLAW ZONE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 427;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "outlaw_zone",
    "twist": "admirers",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CONE ON THE OUTLAW ZONE",
  "primaryLine": "CANTOR: The cone needs a hand at Outlaw Zone. The shift is already short.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The cone sits parked inside twenty of the receiver at Outlaw Zone, delivered dead slow. — CONE ON THE OUTLAW ZONE.",
    "b": "24 cr funded the relief call — CANTOR sends the shift at Outlaw Zone on your credit. — CONE ON THE OUTLAW ZONE.",
    "c": "You left Outlaw Zone. The work stayed with the crew that owned it. — CONE ON THE OUTLAW ZONE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "park_tight",
    "hasProp": true
  }
});
