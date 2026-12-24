// DENT ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_ambush_lane_escort_patrol_lawman_k1",
  "title": "DENT ON THE AMBUSH LANE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the wake station behind the lead",
      "playerLine": "I fall in behind your wake at matched speed and hold it for the six-count through Ambush Lane."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, WARD — send the relief to Ambush Lane; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, WARD — my hull is leaving Ambush Lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "hail": "WARD: Keep the dent behind your drive through Ambush Lane. No passing. — DENT ON THE AMBUSH LANE.",
    "silentBeats": 4,
    "work": "WARD: Fall in behind our wake — sixty to a hundred-eighty, within eight of our pace, a six-count, while the lead makes its hundred. — DENT ON THE AMBUSH LANE.",
    "physical": {
      "isToll": false,
      "grantA": 48,
      "chargeB": 24,
      "keepMotion": true,
      "aSteps": [
        {
          "kind": "trail",
          "of": "hull_0",
          "min": 60,
          "max": 180,
          "holdS": 6,
          "maxRelSpeed": 8,
          "leaderProgress": 100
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
        "a": "WARD: Time ran out on the work ask — DENT ON THE AMBUSH LANE. Nothing owed either way — the lane forgets it.",
        "b": "WARD: The 24 cr stays spent — the relief still runs on your credit at Ambush Lane; the close-in just never came — DENT ON THE AMBUSH LANE.",
        "c": "WARD: Time ran out on the work ask — DENT ON THE AMBUSH LANE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 416;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "ambush_lane",
    "twist": "k1",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "DENT ON THE AMBUSH LANE",
  "primaryLine": "WARD: Keep the dent behind your drive through Ambush Lane. No passing.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You rode the wake station behind the lead while it made its hundred at Ambush Lane. — DENT ON THE AMBUSH LANE.",
    "b": "24 cr funded the relief call — WARD sends the shift at Ambush Lane on your credit. — DENT ON THE AMBUSH LANE.",
    "c": "You left Ambush Lane. The work stayed with the crew that owned it. — DENT ON THE AMBUSH LANE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "trail",
    "hasProp": false
  }
});
