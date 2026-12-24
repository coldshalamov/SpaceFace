// PIN ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_mining_belt_puzzle_fulfillment_named",
  "title": "PIN ON THE MINING BELT",
  "factionId": "faction_fulfillment",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DISPATCH 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DISPATCH 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I will check the pin mark against the older count."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Put both ledgers side by side and read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I will not guess. Leave the pin count open."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "PIN",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "DISPATCH: The pin count fails at mining belt. Find which mark does not belong.",
    "lines": [
      "The answer is written in the part the clerk crossed out.",
      "DISPATCH keeps the pencil beside the blank, not the sum.",
      "The pin has a serial someone still loves.",
      "Nobody in mining belt looks up for engine noise."
    ],
    "work": "DISPATCH: No hurry in this berth. Hold.",
    "spoken": {
      "a": "First mark checked. The mismatch begins one line below it.",
      "b": "Books compared. DISPATCH found the same missing entry twice.",
      "c": "You left it open. The count still waits at mining belt."
    }
  }
});

export const encounterOrder = 508;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "mining_belt",
    "twist": "named",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PIN ON THE MINING BELT",
  "primaryLine": "DISPATCH: The pin count fails at mining belt. Find which mark does not belong.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. DISPATCH found the same missing entry twice.",
    "c": "You left it open. The count still waits at mining belt."
  }
});
