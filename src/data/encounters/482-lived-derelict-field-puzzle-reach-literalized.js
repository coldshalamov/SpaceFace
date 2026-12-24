// STAMP ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_puzzle_reach_literalized",
  "title": "STAMP ON THE DERELICT FIELD",
  "factionId": "faction_reach",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SLIP 1"
    },
    {
      "role": "hull_1",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SLIP 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the stamp mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the stamp count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "SLIP: The stamp count fails at derelict field. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "SLIP keeps the pencil beside the blank, not the sum.",
      "The stamp has a serial someone still loves.",
      "The derelict field hums at one level. Your throttle is not it."
    ],
    "work": "SLIP: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. SLIP found the same missing entry twice.",
      "c": "You left it open. The count still waits at derelict field."
    }
  }
});

export const encounterOrder = 482;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "derelict_field",
    "twist": "literalized",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "STAMP ON THE DERELICT FIELD",
  "primaryLine": "SLIP: The stamp count fails at derelict field. Find which mark does not belong.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. SLIP found the same missing entry twice.",
    "c": "You left it open. The count still waits at derelict field."
  }
});
