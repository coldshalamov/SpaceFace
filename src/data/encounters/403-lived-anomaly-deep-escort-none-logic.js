// VISOR ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_anomaly_deep_escort_none_logic",
  "title": "VISOR ON THE ANOMALY DEEP",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BUOY 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BUOY 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Match the lead through Anomaly Deep",
      "playerLine": "I hold station off your bow while your lead makes its hundred through Anomaly Deep."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, BUOY — send the relief to Anomaly Deep; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, BUOY — my hull is leaving Anomaly Deep."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "hail": "BUOY: Keep the visor behind your drive through Anomaly Deep. No passing. — VISOR ON THE ANOMALY DEEP.",
    "silentBeats": 4,
    "work": "BUOY: Hold station sixty to a hundred-eighty off our bow, an eight-count, while we make a hundred on the lead. — VISOR ON THE ANOMALY DEEP.",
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
        "a": "BUOY: Time ran out on the work ask — VISOR ON THE ANOMALY DEEP. Nothing owed either way — the lane forgets it.",
        "b": "BUOY: The 24 cr stays spent — the relief still runs on your credit at Anomaly Deep; the close-in just never came — VISOR ON THE ANOMALY DEEP.",
        "c": "BUOY: Time ran out on the work ask — VISOR ON THE ANOMALY DEEP. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 403;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "anomaly_deep",
    "twist": "logic",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VISOR ON THE ANOMALY DEEP",
  "primaryLine": "BUOY: Keep the visor behind your drive through Anomaly Deep. No passing.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You held station off the lead for the whole hundred it made at Anomaly Deep. — VISOR ON THE ANOMALY DEEP.",
    "b": "24 cr funded the relief call — BUOY sends the shift at Anomaly Deep on your credit. — VISOR ON THE ANOMALY DEEP.",
    "c": "You left Anomaly Deep. The work stayed with the crew that owned it. — VISOR ON THE ANOMALY DEEP."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "match_lead",
    "hasProp": false
  }
});
