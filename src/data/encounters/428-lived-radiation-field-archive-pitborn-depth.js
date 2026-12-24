// SATCHEL ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_radiation_field_archive_pitborn_depth",
  "title": "SATCHEL ON THE RADIATION FIELD",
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
      "playerLine": "I bring my hull inside sixty and hold dead slow for your scan at Radiation Field."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 18 cr, then close in slow",
      "playerLine": "Take 18 cr, PIT — send the relief to Radiation Field; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, PIT — my hull is leaving Radiation Field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "hail": "PIT: The satchel carries a name at Radiation Field. Read it without adding one. — SATCHEL ON THE RADIATION FIELD.",
    "silentBeats": 4,
    "work": "PIT: Bring your hull inside sixty of us and hold under five for a two-count — the scan needs a clean read. — SATCHEL ON THE RADIATION FIELD.",
    "physical": {
      "isToll": false,
      "grantA": 24,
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
        "a": "PIT: Time ran out on the work ask — SATCHEL ON THE RADIATION FIELD. Nothing owed either way — the lane forgets it.",
        "b": "PIT: The 18 cr stays spent — the relief still runs on your credit at Radiation Field; the close-in just never came — SATCHEL ON THE RADIATION FIELD.",
        "c": "PIT: Time ran out on the work ask — SATCHEL ON THE RADIATION FIELD. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 428;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "radiation_field",
    "twist": "depth",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SATCHEL ON THE RADIATION FIELD",
  "primaryLine": "PIT: The satchel carries a name at Radiation Field. Read it without adding one.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The close scan is logged — your hull held dead slow inside sixty at Radiation Field. — SATCHEL ON THE RADIATION FIELD.",
    "b": "18 cr funded the relief call — PIT sends the shift at Radiation Field on your credit. — SATCHEL ON THE RADIATION FIELD.",
    "c": "You left Radiation Field. The work stayed with the crew that owned it. — SATCHEL ON THE RADIATION FIELD."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "inspect",
    "hasProp": false
  }
});
