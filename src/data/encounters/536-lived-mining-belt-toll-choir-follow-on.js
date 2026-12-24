// DENT ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_mining_belt_toll_choir_follow_on",
  "title": "DENT ON THE MINING BELT",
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
      "label": "Pay the count — 36 cr",
      "playerLine": "Take thirty-six, CANTOR — my hull passes the marker on the far side at Mining Belt."
    },
    {
      "id": "b",
      "label": "Tow the dent clear of the lane",
      "playerLine": "No coin — I tow your dent a hundred-twenty clear of the Mining Belt lane and cut it quiet."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "No coin and no tow, CANTOR — my hull departs Mining Belt."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "DENT",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "CANTOR: The dent is due at Mining Belt. Pay, dispute, or keep moving. — DENT ON THE MINING BELT.",
    "silentBeats": 4,
    "work": "CANTOR: 36 cr clears the count — then cross a hundred-twenty past the hull to the far side, between a hundred and a hundred-sixty of us. Or tow our dent a hundred-twenty clear and leave it settled — under five for a two-count. — DENT ON THE MINING BELT.",
    "physical": {
      "isToll": true,
      "grantA": 0,
      "chargeB": 0,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "oppositeSides",
          "of": "hull_0",
          "min": 100,
          "max": 160,
          "travel": 120
        }
      ],
      "bSteps": [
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
      "timeout": {
        "a": "CANTOR: Count paid, no pass. The lane reopens when the hull crosses — or the count stands and we log the stop at Mining Belt.",
        "b": "CANTOR: Time ran out on the dent ask — DENT ON THE MINING BELT. Nothing owed either way — the lane forgets it.",
        "c": "CANTOR: Time ran out on the dent ask — DENT ON THE MINING BELT. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 536;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "mining_belt",
    "twist": "follow_on",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "DENT ON THE MINING BELT",
  "primaryLine": "CANTOR: The dent is due at Mining Belt. Pay, dispute, or keep moving.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Thirty-six paid, and your hull passed the marker on the far side at Mining Belt. — DENT ON THE MINING BELT.",
    "b": "The dent moved a hundred-twenty clear of the Mining Belt lane — no coin moved. — DENT ON THE MINING BELT.",
    "c": "You left the dent on their board and cleared Mining Belt. — DENT ON THE MINING BELT."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "toll",
    "hasProp": true
  }
});
