// LAMP ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_trade_lane_hunt_verge_layers_none",
  "title": "LAMP ON THE TRADE LANE",
  "factionId": "faction_verge_layers",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VERGE 1"
    },
    {
      "role": "hull_1",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VERGE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the wake station behind the lead",
      "playerLine": "I fall in behind your wake at matched speed and hold it for the six-count through Trade Lane."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, VERGE — send the relief to Trade Lane; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, VERGE — my hull is leaving Trade Lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "hail": "VERGE: We found the lamp trail crossing Trade Lane. Stay outside it. — LAMP ON THE TRADE LANE.",
    "silentBeats": 4,
    "work": "VERGE: Fall in behind our wake — sixty to a hundred-eighty, within eight of our pace, a six-count, while the lead makes its hundred. — LAMP ON THE TRADE LANE.",
    "physical": {
      "isToll": false,
      "grantA": 42,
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
        "a": "VERGE: Time ran out on the work ask — LAMP ON THE TRADE LANE. Nothing owed either way — the lane forgets it.",
        "b": "VERGE: The 24 cr stays spent — the relief still runs on your credit at Trade Lane; the close-in just never came — LAMP ON THE TRADE LANE.",
        "c": "VERGE: Time ran out on the work ask — LAMP ON THE TRADE LANE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 406;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "trade_lane",
    "twist": "none",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "LAMP ON THE TRADE LANE",
  "primaryLine": "VERGE: We found the lamp trail crossing Trade Lane. Stay outside it.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You rode the wake station behind the lead while it made its hundred at Trade Lane. — LAMP ON THE TRADE LANE.",
    "b": "24 cr funded the relief call — VERGE sends the shift at Trade Lane on your credit. — LAMP ON THE TRADE LANE.",
    "c": "You left Trade Lane. The work stayed with the crew that owned it. — LAMP ON THE TRADE LANE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "trail",
    "hasProp": false
  }
});
