// WINCH ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_mining_belt_convoy_understory_logic",
  "title": "WINCH ON THE MINING BELT",
  "factionId": "faction_understory",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SABLE 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SABLE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Thread the escort gap, then hold formation",
      "playerLine": "I cross between the escort pair and hold formation off your lead through Mining Belt."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, SABLE — send the relief to Mining Belt; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, SABLE — my hull is leaving Mining Belt."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "prop": {
      "id": "prop",
      "verb": "noop"
    },
    "hail": "SABLE: The winch rides with this convoy through Mining Belt. Hold formation. — WINCH ON THE MINING BELT.",
    "silentBeats": 4,
    "work": "SABLE: Thread the gap between the two escort hulls — through the middle sixty — then hold station sixty to a hundred-eighty off the lead, an eight-count, while it makes a hundred. — WINCH ON THE MINING BELT.",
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
        "a": "SABLE: Time ran out on the winch ask — WINCH ON THE MINING BELT. Nothing owed either way — the lane forgets it.",
        "b": "SABLE: The 24 cr stays spent — the relief still runs on your credit at Mining Belt; the close-in just never came — WINCH ON THE MINING BELT.",
        "c": "SABLE: Time ran out on the winch ask — WINCH ON THE MINING BELT. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 410;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "mining_belt",
    "twist": "logic",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "WINCH ON THE MINING BELT",
  "primaryLine": "SABLE: The winch rides with this convoy through Mining Belt. Hold formation.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You threaded the gap between the escorts and held formation off the lead at Mining Belt. — WINCH ON THE MINING BELT.",
    "b": "24 cr funded the relief call — SABLE sends the shift at Mining Belt on your credit. — WINCH ON THE MINING BELT.",
    "c": "You left Mining Belt. The work stayed with the crew that owned it. — WINCH ON THE MINING BELT."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "gap_formation",
    "hasProp": false
  }
});
