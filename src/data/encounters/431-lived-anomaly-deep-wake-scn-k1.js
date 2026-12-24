// SCOOP ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_wake_scn_k1",
  "title": "SCOOP ON THE ANOMALY DEEP",
  "factionId": "faction_scn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CLERK 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CLERK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Log the crossing",
      "playerLine": "I crossed the scoop marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the scoop marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "CLERK: Your wake crossed the scoop marker at anomaly deep. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "CLERK checks the bearing before clearing the channel.",
      "The scoop has a serial someone still loves.",
      "Boost all you like; anomaly deep keeps its own volume."
    ],
    "work": "CLERK: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. CLERK watched its light settle back on bearing.",
      "c": "You left the mark. The scoop buoy drifted through anomaly deep."
    }
  }
});

export const encounterOrder = 431;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "anomaly_deep",
    "twist": "k1",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SCOOP ON THE ANOMALY DEEP",
  "primaryLine": "CLERK: Your wake crossed the scoop marker at anomaly deep. Log it or clear it.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. CLERK watched its light settle back on bearing.",
    "c": "You left the mark. The scoop buoy drifted through anomaly deep."
  }
});
