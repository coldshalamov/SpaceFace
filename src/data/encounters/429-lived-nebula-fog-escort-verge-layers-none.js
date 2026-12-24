// RIBBON ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_nebula_fog_escort_verge_layers_none",
  "title": "RIBBON ON THE NEBULA FOG",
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
      "label": "Thread the escort gap, then hold formation",
      "playerLine": "I cross between the escort pair and hold formation off your lead through Nebula Fog."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, VERGE — send the relief to Nebula Fog; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, VERGE — my hull is leaving Nebula Fog."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "hail": "VERGE: Keep the ribbon behind your drive through Nebula Fog. No passing. — RIBBON ON THE NEBULA FOG.",
    "silentBeats": 4,
    "work": "VERGE: Thread the gap between the two escort hulls — through the middle sixty — then hold station sixty to a hundred-eighty off the lead, an eight-count, while it makes a hundred. — RIBBON ON THE NEBULA FOG.",
    "physical": {
      "isToll": false,
      "grantA": 48,
      "chargeB": 24,
      "keepMotion": true,
      "aSteps": [
        {
          "kind": "gapCross",
          "of": [
            "hull_0",
            "hull_1"
          ],
          "within": 60
        },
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
        "a": "VERGE: Time ran out on the work ask — RIBBON ON THE NEBULA FOG. Nothing owed either way — the lane forgets it.",
        "b": "VERGE: The 24 cr stays spent — the relief still runs on your credit at Nebula Fog; the close-in just never came — RIBBON ON THE NEBULA FOG.",
        "c": "VERGE: Time ran out on the work ask — RIBBON ON THE NEBULA FOG. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 429;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "nebula_fog",
    "twist": "none",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "RIBBON ON THE NEBULA FOG",
  "primaryLine": "VERGE: Keep the ribbon behind your drive through Nebula Fog. No passing.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You threaded the gap between the escorts and held formation off the lead at Nebula Fog. — RIBBON ON THE NEBULA FOG.",
    "b": "24 cr funded the relief call — VERGE sends the shift at Nebula Fog on your credit. — RIBBON ON THE NEBULA FOG.",
    "c": "You left Nebula Fog. The work stayed with the crew that owned it. — RIBBON ON THE NEBULA FOG."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "gap_formation",
    "hasProp": false
  }
});
