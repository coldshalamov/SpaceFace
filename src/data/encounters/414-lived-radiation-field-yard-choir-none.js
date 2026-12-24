// SLOT ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_radiation_field_yard_choir_none",
  "title": "SLOT ON THE RADIATION FIELD",
  "factionId": "faction_choir",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Relay the slot past both hulls",
      "playerLine": "I carry the slot past your hull, then the far one — in that order — and let go dead slow."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, CANTOR — send the relief to Radiation Field; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, CANTOR — my hull is leaving Radiation Field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "SLOT",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "CANTOR: The slot needs a hand at Radiation Field. The shift is already short. — SLOT ON THE RADIATION FIELD.",
    "silentBeats": 4,
    "work": "CANTOR: Carry the slot a hundred-twenty on the line — inside sixty of our hull first, then inside sixty of the far hull, in that order. Let go under five, held a two-count. — SLOT ON THE RADIATION FIELD.",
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
        "a": "CANTOR: Time ran out on the work ask — SLOT ON THE RADIATION FIELD. Nothing owed either way — the lane forgets it.",
        "b": "CANTOR: The 24 cr stays spent — the relief still runs on your credit at Radiation Field; the close-in just never came — SLOT ON THE RADIATION FIELD.",
        "c": "CANTOR: Time ran out on the work ask — SLOT ON THE RADIATION FIELD. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 414;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "radiation_field",
    "twist": "none",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLOT ON THE RADIATION FIELD",
  "primaryLine": "CANTOR: The slot needs a hand at Radiation Field. The shift is already short.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The slot passed both hulls in order and rests loose at Radiation Field. — SLOT ON THE RADIATION FIELD.",
    "b": "24 cr funded the relief call — CANTOR sends the shift at Radiation Field on your credit. — SLOT ON THE RADIATION FIELD.",
    "c": "You left Radiation Field. The work stayed with the crew that owned it. — SLOT ON THE RADIATION FIELD."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "relay",
    "hasProp": true
  }
});
