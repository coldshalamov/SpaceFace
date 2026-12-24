// CRADLE ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_civilian_core_patrol_pitborn_depth",
  "title": "CRADLE ON THE CIVILIAN CORE",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Submit to the close scan",
      "playerLine": "I bring my hull inside sixty and hold dead slow for your scan at Civilian Core."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 18 cr, then close in slow",
      "playerLine": "Take 18 cr, PIT — send the relief to Civilian Core; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, PIT — my hull is leaving Civilian Core."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "hail": "PIT: Hold at Civilian Core. The cradle is not on your manifest. — CRADLE ON THE CIVILIAN CORE.",
    "silentBeats": 4,
    "work": "PIT: Bring your hull inside sixty of us and hold under five for a two-count — the scan needs a clean read. — CRADLE ON THE CIVILIAN CORE.",
    "physical": {
      "isToll": false,
      "grantA": 0,
      "chargeB": 18,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "meet",
          "of": "hull_0",
          "dist": 60,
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
        "a": "PIT: Time ran out on the work ask — CRADLE ON THE CIVILIAN CORE. Nothing owed either way — the lane forgets it.",
        "b": "PIT: The 18 cr stays spent — the relief still runs on your credit at Civilian Core; the close-in just never came — CRADLE ON THE CIVILIAN CORE.",
        "c": "PIT: Time ran out on the work ask — CRADLE ON THE CIVILIAN CORE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 405;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "civilian_core",
    "twist": "depth",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CRADLE ON THE CIVILIAN CORE",
  "primaryLine": "PIT: Hold at Civilian Core. The cradle is not on your manifest.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The close scan is logged — your hull held dead slow inside sixty at Civilian Core. — CRADLE ON THE CIVILIAN CORE.",
    "b": "18 cr funded the relief call — PIT sends the shift at Civilian Core on your credit. — CRADLE ON THE CIVILIAN CORE.",
    "c": "You left Civilian Core. The work stayed with the crew that owned it. — CRADLE ON THE CIVILIAN CORE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "inspect",
    "hasProp": false
  }
});
