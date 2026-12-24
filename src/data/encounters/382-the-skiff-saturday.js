// SKIFF SATURDAY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "skiff_saturday",
  "title": "SKIFF SATURDAY",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "HOLLIS 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "HOLLIS 2"
    },
    {
      "role": "hull_2",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 160,
      "dz": 70,
      "scanLabel": "HOLLIS 3"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Marshal the can",
      "playerLine": "I'll marshal the can."
    },
    {
      "id": "b",
      "label": "Time a lap",
      "playerLine": "Timing one lap."
    },
    {
      "id": "c",
      "label": "Order it stopped",
      "playerLine": "Stop the loop."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "HOLLIS: No adults in the loop. Hold the outside.",
    "lines": [
      "Three kid skiffs. One water-can buoy. No guns.",
      "Adults in the loop become the hazard."
    ],
    "work": "HOLLIS: No hurry in this berth. Hold.",
    "spoken": {
      "a": "A can changes hands. Nobody files a kill.",
      "b": "You timed it. The winner already knew.",
      "c": "You ordered it stopped. They will do it tomorrow, wider."
    }
  }
});

export const encounterOrder = 382;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "colony",
    "twist": "none",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "stranger": {
    "sectorId": "sector_tethys_junction",
    "at": {
      "x": -450,
      "z": 980
    },
    "noticeR": 700,
    "minSimS": 0
  },
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SKIFF SATURDAY",
  "primaryLine": "HOLLIS: No adults in the loop. Hold the outside.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "A can changes hands. Nobody files a kill.",
    "b": "You timed it. The winner already knew.",
    "c": "You ordered it stopped. They will do it tomorrow, wider."
  }
});
