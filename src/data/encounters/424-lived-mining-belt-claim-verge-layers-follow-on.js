// GASKET ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_mining_belt_claim_verge_layers_follow_on",
  "title": "GASKET ON THE MINING BELT",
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
      "label": "Park the gasket beside the receiver",
      "playerLine": "I set the gasket inside twenty of your receiver hull and hold it dead slow for the count."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, VERGE — send the relief to Mining Belt; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, VERGE — my hull is leaving Mining Belt."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "GASKET",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "VERGE: The gasket sits inside our claim at Mining Belt. Keep your cutter out. — GASKET ON THE MINING BELT.",
    "silentBeats": 4,
    "work": "VERGE: Tow the gasket over — a hundred-twenty of drag — and park it inside twenty of the receiver, under two for a four-count. — GASKET ON THE MINING BELT.",
    "physical": {
      "isToll": false,
      "grantA": 42,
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
          "dist": 20,
          "maxSpeed": 2,
          "holdS": 4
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
        "a": "VERGE: Time ran out on the gasket ask — GASKET ON THE MINING BELT. Nothing owed either way — the lane forgets it.",
        "b": "VERGE: The 24 cr stays spent — the relief still runs on your credit at Mining Belt; the close-in just never came — GASKET ON THE MINING BELT.",
        "c": "VERGE: Time ran out on the gasket ask — GASKET ON THE MINING BELT. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 424;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "mining_belt",
    "twist": "follow_on",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GASKET ON THE MINING BELT",
  "primaryLine": "VERGE: The gasket sits inside our claim at Mining Belt. Keep your cutter out.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The gasket sits parked inside twenty of the receiver at Mining Belt, delivered dead slow. — GASKET ON THE MINING BELT.",
    "b": "24 cr funded the relief call — VERGE sends the shift at Mining Belt on your credit. — GASKET ON THE MINING BELT.",
    "c": "You left Mining Belt. The work stayed with the crew that owned it. — GASKET ON THE MINING BELT."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "park_tight",
    "hasProp": true
  }
});
