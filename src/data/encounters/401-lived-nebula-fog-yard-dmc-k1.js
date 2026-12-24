// SCOOP ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_nebula_fog_yard_dmc_k1",
  "title": "SCOOP ON THE NEBULA FOG",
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
      "label": "Tow the scoop to the receiver",
      "playerLine": "I will put my line on the scoop and settle it at the receiver hull myself."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, FOREMAN — send the relief to Nebula Fog; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, FOREMAN — my hull is leaving Nebula Fog."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "SCOOP",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "FOREMAN: The scoop needs a hand at Nebula Fog. The shift is already short. — SCOOP ON THE NEBULA FOG.",
    "silentBeats": 4,
    "work": "FOREMAN: Tether the scoop and haul it to the receiver hull — a hundred-twenty of drag before you let go — then cut it quiet, under three, held a three-count, inside thirty. — SCOOP ON THE NEBULA FOG.",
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
          "dist": 30,
          "maxSpeed": 3,
          "holdS": 3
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
        "a": "FOREMAN: Time ran out on the work ask — SCOOP ON THE NEBULA FOG. Nothing owed either way — the lane forgets it.",
        "b": "FOREMAN: The 24 cr stays spent — the relief still runs on your credit at Nebula Fog; the close-in just never came — SCOOP ON THE NEBULA FOG.",
        "c": "FOREMAN: Time ran out on the work ask — SCOOP ON THE NEBULA FOG. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 401;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "nebula_fog",
    "twist": "k1",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SCOOP ON THE NEBULA FOG",
  "primaryLine": "FOREMAN: The scoop needs a hand at Nebula Fog. The shift is already short.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The scoop came in on your line and rests inside thirty of the receiver at Nebula Fog. — SCOOP ON THE NEBULA FOG.",
    "b": "24 cr funded the relief call — FOREMAN sends the shift at Nebula Fog on your credit. — SCOOP ON THE NEBULA FOG.",
    "c": "You left Nebula Fog. The work stayed with the crew that owned it. — SCOOP ON THE NEBULA FOG."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "tow_settle",
    "hasProp": true
  }
});
