// SLOT ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_puzzle_archive_literalized",
  "title": "SLOT ON THE BORDER CHECKPOINT",
  "factionId": "faction_archive",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": 0,
      "dz": 0,
      "scanLabel": "ARCHIVIST 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": -150,
      "dz": 90,
      "scanLabel": "ARCHIVIST 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the slot mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the slot count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "ARCHIVIST: The slot count fails at border checkpoint. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "ARCHIVIST keeps the pencil beside the blank, not the sum.",
      "The slot has a serial someone still loves.",
      "The noise in border checkpoint was running before your drive."
    ],
    "work": "ARCHIVIST: Holding. The work decides when it is done.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. ARCHIVIST found the same missing entry twice.",
      "c": "You left it open. The count still waits at border checkpoint."
    }
  }
});

export const encounterOrder = 534;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "border_checkpoint",
    "twist": "literalized",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLOT ON THE BORDER CHECKPOINT",
  "primaryLine": "ARCHIVIST: The slot count fails at border checkpoint. Find which mark does not belong.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. ARCHIVIST found the same missing entry twice.",
    "c": "You left it open. The count still waits at border checkpoint."
  }
});
