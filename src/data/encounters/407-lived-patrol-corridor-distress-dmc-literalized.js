// PUCK ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_patrol_corridor_distress_dmc_literalized",
  "title": "PUCK ON THE PATROL CORRIDOR",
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
      "label": "Drag the puck clear of the lane",
      "playerLine": "Line on the puck — I pull it a hundred-twenty out of the Patrol Corridor lane and cut it quiet."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 30 cr, then close in slow",
      "playerLine": "Take 30 cr, FOREMAN — send the relief to Patrol Corridor; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, FOREMAN — my hull is leaving Patrol Corridor."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "PUCK",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "FOREMAN: A distress call names the puck near Patrol Corridor. Answer or stand clear. — PUCK ON THE PATROL CORRIDOR.",
    "silentBeats": 4,
    "work": "FOREMAN: Line on the puck. Drag it past the hundred-twenty mark, then cut it quiet — under five, held a two-count, when the line comes off. — PUCK ON THE PATROL CORRIDOR.",
    "physical": {
      "isToll": false,
      "grantA": 60,
      "chargeB": 30,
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
        "a": "FOREMAN: Time ran out on the work ask — PUCK ON THE PATROL CORRIDOR. Nothing owed either way — the lane forgets it.",
        "b": "FOREMAN: The 30 cr stays spent — the relief still runs on your credit at Patrol Corridor; the close-in just never came — PUCK ON THE PATROL CORRIDOR.",
        "c": "FOREMAN: Time ran out on the work ask — PUCK ON THE PATROL CORRIDOR. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 407;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "patrol_corridor",
    "twist": "literalized",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PUCK ON THE PATROL CORRIDOR",
  "primaryLine": "FOREMAN: A distress call names the puck near Patrol Corridor. Answer or stand clear.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The puck drifted a hundred-twenty clear of its berth at Patrol Corridor and settled on its own. — PUCK ON THE PATROL CORRIDOR.",
    "b": "30 cr funded the relief call — FOREMAN sends the shift at Patrol Corridor on your credit. — PUCK ON THE PATROL CORRIDOR.",
    "c": "You left Patrol Corridor. The work stayed with the crew that owned it. — PUCK ON THE PATROL CORRIDOR."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "tow_clear",
    "hasProp": true
  }
});
