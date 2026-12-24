// WINCH ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_wake_archive_logic",
  "title": "WINCH ON THE RADIATION FIELD",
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
      "label": "Log the crossing",
      "playerLine": "I crossed the winch marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the winch marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "ARCHIVIST: Your wake crossed the winch marker at radiation field. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "ARCHIVIST checks the bearing before clearing the channel.",
      "The winch has a serial someone still loves.",
      "The noise in radiation field was running before your drive."
    ],
    "work": "ARCHIVIST: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. ARCHIVIST watched its light settle back on bearing.",
      "c": "You left the mark. The winch buoy drifted through radiation field."
    }
  }
});

export const encounterOrder = 470;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "radiation_field",
    "twist": "logic",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "WINCH ON THE RADIATION FIELD",
  "primaryLine": "ARCHIVIST: Your wake crossed the winch marker at radiation field. Log it or clear it.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. ARCHIVIST watched its light settle back on bearing.",
    "c": "You left the mark. The winch buoy drifted through radiation field."
  }
});
