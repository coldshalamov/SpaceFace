// LAMP ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_wake_none_none",
  "title": "LAMP ON THE DERELICT FIELD",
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
      "label": "Log the crossing",
      "playerLine": "I crossed the lamp marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the lamp marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "BUOY: Your wake crossed the lamp marker at derelict field. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "BUOY checks the bearing before clearing the channel.",
      "The lamp has a serial someone still loves.",
      "The derelict field hums at one level. Your throttle is not it."
    ],
    "work": "BUOY: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. BUOY watched its light settle back on bearing.",
      "c": "You left the mark. The lamp buoy drifted through derelict field."
    }
  }
});

export const encounterOrder = 496;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "derelict_field",
    "twist": "none",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "LAMP ON THE DERELICT FIELD",
  "primaryLine": "BUOY: Your wake crossed the lamp marker at derelict field. Log it or clear it.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. BUOY watched its light settle back on bearing.",
    "c": "You left the mark. The lamp buoy drifted through derelict field."
  }
});
