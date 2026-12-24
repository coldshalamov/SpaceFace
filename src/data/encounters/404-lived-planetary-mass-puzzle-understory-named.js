// ADDENDUM ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_planetary_mass_puzzle_understory_named",
  "title": "ADDENDUM ON THE PLANETARY MASS",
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
      "label": "Make the round trip between hulls",
      "playerLine": "Ours, theirs, ours again — three separate ring entries logged at Planetary Mass."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, SABLE — send the relief to Planetary Mass; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, SABLE — my hull is leaving Planetary Mass."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "hail": "SABLE: The addendum count fails at Planetary Mass. Find which mark does not belong. — ADDENDUM ON THE PLANETARY MASS.",
    "silentBeats": 4,
    "work": "SABLE: Ours, theirs, ours again. Three separate seventy-ring entries — the record needs the round trip. — ADDENDUM ON THE PLANETARY MASS.",
    "physical": {
      "isToll": false,
      "grantA": 36,
      "chargeB": 24,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "visit",
          "of": "hull_0"
        },
        {
          "kind": "visit",
          "of": "hull_1"
        },
        {
          "kind": "visit",
          "of": "hull_0"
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
        "a": "SABLE: Time ran out on the work ask — ADDENDUM ON THE PLANETARY MASS. Nothing owed either way — the lane forgets it.",
        "b": "SABLE: The 24 cr stays spent — the relief still runs on your credit at Planetary Mass; the close-in just never came — ADDENDUM ON THE PLANETARY MASS.",
        "c": "SABLE: Time ran out on the work ask — ADDENDUM ON THE PLANETARY MASS. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 404;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "planetary_mass",
    "twist": "named",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ADDENDUM ON THE PLANETARY MASS",
  "primaryLine": "SABLE: The addendum count fails at Planetary Mass. Find which mark does not belong.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The round trip is logged — three separate ring entries at Planetary Mass. — ADDENDUM ON THE PLANETARY MASS.",
    "b": "24 cr funded the relief call — SABLE sends the shift at Planetary Mass on your credit. — ADDENDUM ON THE PLANETARY MASS.",
    "c": "You left Planetary Mass. The work stayed with the crew that owned it. — ADDENDUM ON THE PLANETARY MASS."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "visit_aba",
    "hasProp": false
  }
});
