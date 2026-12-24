// SHADE ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_puzzle_choir_depth",
  "title": "SHADE ON THE NEBULA FOG",
  "factionId": "faction_choir",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the shade mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the shade count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "CANTOR: The shade count fails at nebula fog. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "CANTOR keeps the pencil beside the blank, not the sum.",
      "The shade has a serial someone still loves.",
      "Full burn changes the distance, not how nebula fog sounds."
    ],
    "work": "CANTOR: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. CANTOR found the same missing entry twice.",
      "c": "You left it open. The count still waits at nebula fog."
    }
  }
});

export const encounterOrder = 443;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "nebula_fog",
    "twist": "depth",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SHADE ON THE NEBULA FOG",
  "primaryLine": "CANTOR: The shade count fails at nebula fog. Find which mark does not belong.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. CANTOR found the same missing entry twice.",
    "c": "You left it open. The count still waits at nebula fog."
  }
});
