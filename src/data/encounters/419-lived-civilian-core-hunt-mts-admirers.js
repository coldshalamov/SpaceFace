// ASH ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_civilian_core_hunt_mts_admirers",
  "title": "ASH ON THE CIVILIAN CORE",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read both hulls in order",
      "playerLine": "I enter each ring in turn — your hull first, then the far one at Civilian Core."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, DESK — send the relief to Civilian Core; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, DESK — my hull is leaving Civilian Core."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "hail": "DESK: We found the ash trail crossing Civilian Core. Stay outside it. — ASH ON THE CIVILIAN CORE.",
    "silentBeats": 4,
    "work": "DESK: Read both hulls in order — ours first, then theirs. Enter each seventy ring. — ASH ON THE CIVILIAN CORE.",
    "physical": {
      "isToll": false,
      "grantA": 42,
      "chargeB": 24,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "visit",
          "of": "hull_0"
        },
        {
          "kind": "visit",
          "of": "hull_1"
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
        "a": "DESK: Time ran out on the work ask — ASH ON THE CIVILIAN CORE. Nothing owed either way — the lane forgets it.",
        "b": "DESK: The 24 cr stays spent — the relief still runs on your credit at Civilian Core; the close-in just never came — ASH ON THE CIVILIAN CORE.",
        "c": "DESK: Time ran out on the work ask — ASH ON THE CIVILIAN CORE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 419;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "civilian_core",
    "twist": "admirers",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ASH ON THE CIVILIAN CORE",
  "primaryLine": "DESK: We found the ash trail crossing Civilian Core. Stay outside it.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Both hulls read in order — the Civilian Core record has its comparison. — ASH ON THE CIVILIAN CORE.",
    "b": "24 cr funded the relief call — DESK sends the shift at Civilian Core on your credit. — ASH ON THE CIVILIAN CORE.",
    "c": "You left Civilian Core. The work stayed with the crew that owned it. — ASH ON THE CIVILIAN CORE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "visit_ab",
    "hasProp": false
  }
});
