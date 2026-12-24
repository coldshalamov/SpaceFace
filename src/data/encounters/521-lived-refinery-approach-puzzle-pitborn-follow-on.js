// SCOOP ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_puzzle_pitborn_follow_on",
  "title": "SCOOP ON THE REFINERY APPROACH",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the scoop mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the scoop count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "PIT: The scoop count fails at refinery approach. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "PIT keeps the pencil beside the blank, not the sum.",
      "The scoop has a serial someone still loves.",
      "Full burn changes the distance, not how refinery approach sounds."
    ],
    "work": "PIT: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. PIT found the same missing entry twice.",
      "c": "You left it open. The count still waits at refinery approach."
    }
  }
});

export const encounterOrder = 521;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "refinery_approach",
    "twist": "follow_on",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SCOOP ON THE REFINERY APPROACH",
  "primaryLine": "PIT: The scoop count fails at refinery approach. Find which mark does not belong.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. PIT found the same missing entry twice.",
    "c": "You left it open. The count still waits at refinery approach."
  }
});
