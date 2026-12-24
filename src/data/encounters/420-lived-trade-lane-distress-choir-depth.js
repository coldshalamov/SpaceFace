// KETTLE ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_trade_lane_distress_choir_depth",
  "title": "KETTLE ON THE TRADE LANE",
  "factionId": "faction_choir",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Drag the kettle clear of the lane",
      "playerLine": "Line on the kettle — I pull it a hundred-twenty out of the Trade Lane lane and cut it quiet."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 30 cr, then close in slow",
      "playerLine": "Take 30 cr, CANTOR — send the relief to Trade Lane; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, CANTOR — my hull is leaving Trade Lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "KETTLE",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "CANTOR: A distress call names the kettle near Trade Lane. Answer or stand clear. — KETTLE ON THE TRADE LANE.",
    "silentBeats": 4,
    "work": "CANTOR: Line on the kettle. Drag it past the hundred-twenty mark, then cut it quiet — under five, held a two-count, when the line comes off. — KETTLE ON THE TRADE LANE.",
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
        "a": "CANTOR: Time ran out on the work ask — KETTLE ON THE TRADE LANE. Nothing owed either way — the lane forgets it.",
        "b": "CANTOR: The 30 cr stays spent — the relief still runs on your credit at Trade Lane; the close-in just never came — KETTLE ON THE TRADE LANE.",
        "c": "CANTOR: Time ran out on the work ask — KETTLE ON THE TRADE LANE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 420;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "trade_lane",
    "twist": "depth",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "KETTLE ON THE TRADE LANE",
  "primaryLine": "CANTOR: A distress call names the kettle near Trade Lane. Answer or stand clear.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The kettle drifted a hundred-twenty clear of its berth at Trade Lane and settled on its own. — KETTLE ON THE TRADE LANE.",
    "b": "30 cr funded the relief call — CANTOR sends the shift at Trade Lane on your credit. — KETTLE ON THE TRADE LANE.",
    "c": "You left Trade Lane. The work stayed with the crew that owned it. — KETTLE ON THE TRADE LANE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "tow_clear",
    "hasProp": true
  }
});
