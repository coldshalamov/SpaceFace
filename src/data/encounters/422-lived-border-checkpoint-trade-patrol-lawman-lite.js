// STAMP ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_border_checkpoint_trade_patrol_lawman_literalized",
  "title": "STAMP ON THE BORDER CHECKPOINT",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "WARD 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Work the stamp under line load",
      "playerLine": "Line on the stamp — I hold real load for the two-count before I cut it loose."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 18 cr, then close in slow",
      "playerLine": "Take 18 cr, WARD — send the relief to Border Checkpoint; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, WARD — my hull is leaving Border Checkpoint."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "STAMP",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "WARD: The stamp is the whole lot. Border Checkpoint has room to bargain. — STAMP ON THE BORDER CHECKPOINT.",
    "silentBeats": 4,
    "work": "WARD: Line on the stamp, pull it onto the hook — hold line load past a third for a two-count — then cut the line. — STAMP ON THE BORDER CHECKPOINT.",
    "physical": {
      "isToll": false,
      "grantA": 36,
      "chargeB": 18,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "latched"
        },
        {
          "kind": "strained",
          "loadMin": 0.35,
          "holdS": 2
        },
        {
          "kind": "released"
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
        "a": "WARD: Time ran out on the work ask — STAMP ON THE BORDER CHECKPOINT. Nothing owed either way — the lane forgets it.",
        "b": "WARD: The 18 cr stays spent — the relief still runs on your credit at Border Checkpoint; the close-in just never came — STAMP ON THE BORDER CHECKPOINT.",
        "c": "WARD: Time ran out on the work ask — STAMP ON THE BORDER CHECKPOINT. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 422;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "border_checkpoint",
    "twist": "literalized",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "STAMP ON THE BORDER CHECKPOINT",
  "primaryLine": "WARD: The stamp is the whole lot. Border Checkpoint has room to bargain.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The stamp rode real line load at Border Checkpoint before you cut it free. — STAMP ON THE BORDER CHECKPOINT.",
    "b": "18 cr funded the relief call — WARD sends the shift at Border Checkpoint on your credit. — STAMP ON THE BORDER CHECKPOINT.",
    "c": "You left Border Checkpoint. The work stayed with the crew that owned it. — STAMP ON THE BORDER CHECKPOINT."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "strain",
    "hasProp": true
  }
});
