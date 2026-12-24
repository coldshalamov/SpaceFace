// CRADLE ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_colony_puzzle_scn_depth",
  "title": "CRADLE ON THE COLONY",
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
      "label": "Check the first mark",
      "playerLine": "I will check the cradle mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the cradle count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "CLERK: The cradle count fails at colony. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "CLERK keeps the pencil beside the blank, not the sum.",
      "The cradle has a serial someone still loves.",
      "The colony sounds the same at idle or at full burn."
    ],
    "interstitial": "Three of the marks on the cradle board share the same careful handwriting.",
    "work": "CLERK: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. CLERK found the same missing entry twice.",
      "c": "You left it open. The count still waits at colony."
    }
  }
});

export const encounterOrder = 495;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "colony",
    "twist": "depth",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CRADLE ON THE COLONY",
  "primaryLine": "CLERK: The cradle count fails at colony. Find which mark does not belong.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. CLERK found the same missing entry twice.",
    "c": "You left it open. The count still waits at colony."
  }
});
