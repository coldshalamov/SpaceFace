// CONE ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_puzzle_free_depth",
  "title": "CONE ON THE PATROL CORRIDOR",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the cone mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the cone count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "NELL: The cone count fails at patrol corridor. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "NELL keeps the pencil beside the blank, not the sum.",
      "The cone has a serial someone still loves.",
      "The noise in patrol corridor was running before your drive."
    ],
    "work": "NELL: Holding. The work decides when it is done.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. NELL found the same missing entry twice.",
      "c": "You left it open. The count still waits at patrol corridor."
    }
  }
});

export const encounterOrder = 547;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "patrol_corridor",
    "twist": "depth",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CONE ON THE PATROL CORRIDOR",
  "primaryLine": "NELL: The cone count fails at patrol corridor. Find which mark does not belong.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. NELL found the same missing entry twice.",
    "c": "You left it open. The count still waits at patrol corridor."
  }
});
