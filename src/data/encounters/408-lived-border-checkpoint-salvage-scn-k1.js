// TAG ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_border_checkpoint_salvage_scn_k1",
  "title": "TAG ON THE BORDER CHECKPOINT",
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
      "label": "Tow the tag to the receiver",
      "playerLine": "I will put my line on the tag and settle it at the receiver hull myself."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, CLERK — send the relief to Border Checkpoint; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, CLERK — my hull is leaving Border Checkpoint."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "TAG",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "CLERK: The tag came loose at Border Checkpoint. We have not called it scrap. — TAG ON THE BORDER CHECKPOINT.",
    "silentBeats": 4,
    "work": "CLERK: Tether the tag and haul it to the receiver hull — a hundred-twenty of drag before you let go — then cut it quiet, under three, held a three-count, inside thirty. — TAG ON THE BORDER CHECKPOINT.",
    "physical": {
      "isToll": false,
      "grantA": 54,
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
          "dist": 30,
          "maxSpeed": 3,
          "holdS": 3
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
        "a": "CLERK: Time ran out on the work ask — TAG ON THE BORDER CHECKPOINT. Nothing owed either way — the lane forgets it.",
        "b": "CLERK: The 24 cr stays spent — the relief still runs on your credit at Border Checkpoint; the close-in just never came — TAG ON THE BORDER CHECKPOINT.",
        "c": "CLERK: Time ran out on the work ask — TAG ON THE BORDER CHECKPOINT. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 408;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "border_checkpoint",
    "twist": "k1",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "TAG ON THE BORDER CHECKPOINT",
  "primaryLine": "CLERK: The tag came loose at Border Checkpoint. We have not called it scrap.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The tag came in on your line and rests inside thirty of the receiver at Border Checkpoint. — TAG ON THE BORDER CHECKPOINT.",
    "b": "24 cr funded the relief call — CLERK sends the shift at Border Checkpoint on your credit. — TAG ON THE BORDER CHECKPOINT.",
    "c": "You left Border Checkpoint. The work stayed with the crew that owned it. — TAG ON THE BORDER CHECKPOINT."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "tow_settle",
    "hasProp": true
  }
});
