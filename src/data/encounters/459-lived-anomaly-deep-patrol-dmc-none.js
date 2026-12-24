// RIBBON ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_patrol_dmc_none",
  "title": "RIBBON ON THE ANOMALY DEEP",
  "factionId": "faction_dmc",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": 0,
      "dz": 0,
      "scanLabel": "FOREMAN 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": -150,
      "dz": 90,
      "scanLabel": "FOREMAN 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the ribbon against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, FOREMAN; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving anomaly deep."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "FOREMAN: Hold at anomaly deep. The ribbon is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "FOREMAN marks the stop before the scanner warms.",
      "The ribbon has a serial someone still loves.",
      "Boost all you like; anomaly deep keeps its own volume."
    ],
    "work": "FOREMAN: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Scan complete. The ribbon remains in the same place.",
      "b": "Question filed. FOREMAN has to answer it next shift.",
      "c": "You left. The patrol kept its route through anomaly deep."
    }
  }
});

export const encounterOrder = 459;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "anomaly_deep",
    "twist": "none",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "RIBBON ON THE ANOMALY DEEP",
  "primaryLine": "FOREMAN: Hold at anomaly deep. The ribbon is not on your manifest.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The ribbon remains in the same place.",
    "b": "Question filed. FOREMAN has to answer it next shift.",
    "c": "You left. The patrol kept its route through anomaly deep."
  }
});
