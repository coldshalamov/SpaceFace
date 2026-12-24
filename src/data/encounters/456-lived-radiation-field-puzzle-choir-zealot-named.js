// HYMN ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_puzzle_choir_zealot_named",
  "title": "HYMN ON THE RADIATION FIELD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the hymn mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the hymn count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "CANTOR: The hymn count fails at radiation field. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "CANTOR keeps the pencil beside the blank, not the sum.",
      "The hymn has a serial someone still loves.",
      "Full burn changes the distance, not how radiation field sounds."
    ],
    "work": "CANTOR: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. CANTOR found the same missing entry twice.",
      "c": "You left it open. The count still waits at radiation field."
    }
  }
});

export const encounterOrder = 456;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "radiation_field",
    "twist": "named",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "HYMN ON THE RADIATION FIELD",
  "primaryLine": "CANTOR: The hymn count fails at radiation field. Find which mark does not belong.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. CANTOR found the same missing entry twice.",
    "c": "You left it open. The count still waits at radiation field."
  }
});
