// BOOT ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_refinery_approach_convoy_helix_k1",
  "title": "BOOT ON THE REFINERY APPROACH",
  "factionId": "faction_helix",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": 0,
      "dz": 0,
      "scanLabel": "HX-12 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": -150,
      "dz": 90,
      "scanLabel": "HX-12 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Match the lead through Refinery Approach",
      "playerLine": "I hold station off your bow while your lead makes its hundred through Refinery Approach."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, HX-12 — send the relief to Refinery Approach; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, HX-12 — my hull is leaving Refinery Approach."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "hail": "HX-12 — VARIANCE FILE OPEN. BOOT IS IN THE LANE. NO ACTION REQUIRED. — BOOT ON THE REFINERY APPROACH.",
    "silentBeats": 4,
    "work": "HX-12: Hold station sixty to a hundred-eighty off our bow, an eight-count, while we make a hundred on the lead. — BOOT ON THE REFINERY APPROACH.",
    "physical": {
      "isToll": false,
      "grantA": 48,
      "chargeB": 24,
      "keepMotion": true,
      "aSteps": [
        {
          "kind": "formation",
          "of": "hull_0",
          "min": 60,
          "max": 180,
          "holdS": 8,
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
        "a": "HX-12: Time ran out on the work ask — BOOT ON THE REFINERY APPROACH. Nothing owed either way — the lane forgets it.",
        "b": "HX-12: The 24 cr stays spent — the relief still runs on your credit at Refinery Approach; the close-in just never came — BOOT ON THE REFINERY APPROACH.",
        "c": "HX-12: Time ran out on the work ask — BOOT ON THE REFINERY APPROACH. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 423;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "refinery_approach",
    "twist": "k1",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BOOT ON THE REFINERY APPROACH",
  "primaryLine": "HX-12 — VARIANCE FILE OPEN. BOOT IS IN THE LANE. NO ACTION REQUIRED.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You held station off the lead for the whole hundred it made at Refinery Approach. — BOOT ON THE REFINERY APPROACH.",
    "b": "24 cr funded the relief call — HX-12 sends the shift at Refinery Approach on your credit. — BOOT ON THE REFINERY APPROACH.",
    "c": "You left Refinery Approach. The work stayed with the crew that owned it. — BOOT ON THE REFINERY APPROACH."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "match_lead",
    "hasProp": false
  }
});
