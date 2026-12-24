// WINCH ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Helios Station card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_puzzle_none_named",
  "title": "WINCH ON THE TRADE LANE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BUOY 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BUOY 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Check the first mark",
      "playerLine": "I’ll check the winch mark against the older manifest."
    },
    {
      "id": "b",
      "label": "Compare both books",
      "playerLine": "Both ledgers, side by side. I’ll read the gap aloud."
    },
    {
      "id": "c",
      "label": "Leave it unsolved",
      "playerLine": "I won’t guess. The hub can keep its blank."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "BUOY: The winch count fails on the freight spine. Find the mark that never shipped.",
    "lines": [
      "The answer sits in the margin the clerk crossed out, twice, neatly.",
      "BUOY keeps the pencil beside the blank, the way the hub keeps Bay 7.",
      "The winch was logged as lost, then found, then logged again.",
      "The spine’s tally still lists a berth for a fleet that never came home."
    ],
    "work": "BUOY: Holding. The count finishes when the last ticket closes.",
    "spoken": {
      "a": "First mark checked. The mismatch starts one war back, one line down.",
      "b": "Books compared. The same missing entry, filed in two handwritings.",
      "c": "You left it open. The count still holds a berth at the hub."
    }
  }
});

export const encounterOrder = 560;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "trade_lane",
    "twist": "named",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "WINCH ON THE TRADE LANE",
  "primaryLine": "BUOY: The winch count fails on the freight spine. Find the mark that never shipped.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "First mark checked. The mismatch begins one line below it.",
    "b": "Books compared. BUOY found the same missing entry twice.",
    "c": "You left it open. The count still waits at trade lane."
  }
});
