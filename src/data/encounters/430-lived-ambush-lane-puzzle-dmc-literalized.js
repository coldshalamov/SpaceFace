// PLAQUE ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_ambush_lane_puzzle_dmc_literalized",
  "title": "PLAQUE ON THE AMBUSH LANE",
  "factionId": "faction_dmc",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": 0,
      "dz": 0,
      "scanLabel": "FOREMAN 1"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the plaque mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the plaque count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "FOREMAN: The plaque count fails at ambush lane. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "FOREMAN keeps the pencil beside the blank, not the sum.",
      "The plaque has a serial someone still loves.",
      "Full burn changes the distance, not how ambush lane sounds."
    ],
    "work": "FOREMAN: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. FOREMAN found the same missing entry twice.",
      "c": "You left it open. The count still waits at ambush lane."
    }
  }
});

export const encounterOrder = 430;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "ambush_lane",
    "twist": "literalized",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PLAQUE ON THE AMBUSH LANE",
  "primaryLine": "FOREMAN: The plaque count fails at ambush lane. Find which mark does not belong.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. FOREMAN found the same missing entry twice.",
    "c": "You left it open. The count still waits at ambush lane."
  }
});
