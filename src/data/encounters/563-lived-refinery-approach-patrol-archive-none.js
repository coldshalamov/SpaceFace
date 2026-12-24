// SHADE ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_patrol_archive_none",
  "title": "SHADE ON THE REFINERY APPROACH",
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
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the shade against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, ARCHIVIST; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving refinery approach."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "ARCHIVIST: Hold at refinery approach. The shade is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "ARCHIVIST marks the stop before the scanner warms.",
      "The shade has a serial someone still loves.",
      "The refinery approach hums at one level. Your throttle is not it."
    ],
    "work": "ARCHIVIST: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Scan complete. The shade remains in the same place.",
      "b": "Question filed. ARCHIVIST has to answer it next shift.",
      "c": "You left. The patrol kept its route through refinery approach."
    }
  }
});

export const encounterOrder = 563;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "refinery_approach",
    "twist": "none",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SHADE ON THE REFINERY APPROACH",
  "primaryLine": "ARCHIVIST: Hold at refinery approach. The shade is not on your manifest.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The shade remains in the same place.",
    "b": "Question filed. ARCHIVIST has to answer it next shift.",
    "c": "You left. The patrol kept its route through refinery approach."
  }
});
