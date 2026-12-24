// CAN ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_convoy_mts_follow_on",
  "title": "CAN ON THE ANOMALY DEEP",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take rear watch",
      "playerLine": "I will take the rear and count every convoy lamp."
    },
    {
      "id": "b",
      "label": "Open a lane",
      "playerLine": "I can clear the anomaly deep crossing for the last hull."
    },
    {
      "id": "c",
      "label": "Let them pass",
      "playerLine": "I am not joining. Keep the can inside your formation."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "DESK: The can rides with this convoy through anomaly deep. Hold formation.",
    "lines": [
      "The convoy keeps one empty slot for a hull that never came.",
      "DESK calls each lamp by position, not by name.",
      "The can has a serial someone still loves.",
      "Nobody in anomaly deep looks up for engine noise."
    ],
    "work": "DESK: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Rear watch held. Every lamp came through in the same order.",
      "b": "Lane opened. The last hull passed without spending its reserve.",
      "c": "You let them pass. The can stayed in convoy."
    }
  }
});

export const encounterOrder = 529;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "anomaly_deep",
    "twist": "follow_on",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CAN ON THE ANOMALY DEEP",
  "primaryLine": "DESK: The can rides with this convoy through anomaly deep. Hold formation.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Rear watch held. Every lamp came through in the same order.",
    "b": "Lane opened. The last hull passed without spending its reserve.",
    "c": "You let them pass. The can stayed in convoy."
  }
});
