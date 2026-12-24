// COURTESY HONK — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "courtesy_honk",
  "title": "COURTESY HONK",
  "factionId": "faction_scn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "WARD 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Trade flashes",
      "playerLine": "Flashing back."
    },
    {
      "id": "b",
      "label": "File both",
      "playerLine": "File both of us."
    },
    {
      "id": "c",
      "label": "Pretend no overlap",
      "playerLine": "No overlap."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "WARD: You were inside my number. I flashed. You did not. File, or don't.",
    "lines": [
      "Two pins, one near-miss, no mines.",
      "Courtesy is a flash, not a fine."
    ],
    "work": "WARD: No hurry in this berth. Hold.",
    "spoken": {
      "a": "A horn instead of a report.",
      "b": "Two reports. The lane learns your name.",
      "c": "You pretended. The flash is still on their log."
    }
  }
});

export const encounterOrder = 385;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "trade_lane",
    "twist": "none",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "COURTESY HONK",
  "primaryLine": "WARD: You were inside my number. I flashed. You did not. File, or don't.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "A horn instead of a report.",
    "b": "Two reports. The lane learns your name.",
    "c": "You pretended. The flash is still on their log."
  }
});
