// FILTER ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_ambush_lane_archive_scn_follow_on",
  "title": "FILTER ON THE AMBUSH LANE",
  "factionId": "faction_scn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CLERK 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CLERK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read both hulls in order",
      "playerLine": "I enter each ring in turn — your hull first, then the far one at Ambush Lane."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 18 cr, then close in slow",
      "playerLine": "Take 18 cr, CLERK — send the relief to Ambush Lane; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, CLERK — my hull is leaving Ambush Lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "hail": "CLERK: The filter carries a name at Ambush Lane. Read it without adding one. — FILTER ON THE AMBUSH LANE.",
    "silentBeats": 4,
    "work": "CLERK: Read both hulls in order — ours first, then theirs. Enter each seventy ring. — FILTER ON THE AMBUSH LANE.",
    "physical": {
      "isToll": false,
      "grantA": 24,
      "chargeB": 18,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "visit",
          "of": "hull_0"
        },
        {
          "kind": "visit",
          "of": "hull_1"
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
        "a": "CLERK: Time ran out on the work ask — FILTER ON THE AMBUSH LANE. Nothing owed either way — the lane forgets it.",
        "b": "CLERK: The 18 cr stays spent — the relief still runs on your credit at Ambush Lane; the close-in just never came — FILTER ON THE AMBUSH LANE.",
        "c": "CLERK: Time ran out on the work ask — FILTER ON THE AMBUSH LANE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 402;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "ambush_lane",
    "twist": "follow_on",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "FILTER ON THE AMBUSH LANE",
  "primaryLine": "CLERK: The filter carries a name at Ambush Lane. Read it without adding one.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Both hulls read in order — the Ambush Lane record has its comparison. — FILTER ON THE AMBUSH LANE.",
    "b": "18 cr funded the relief call — CLERK sends the shift at Ambush Lane on your credit. — FILTER ON THE AMBUSH LANE.",
    "c": "You left Ambush Lane. The work stayed with the crew that owned it. — FILTER ON THE AMBUSH LANE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "visit_ab",
    "hasProp": false
  }
});
