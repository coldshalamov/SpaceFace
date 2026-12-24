// SPAR ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_wake_mts_k1",
  "title": "SPAR ON THE REFINERY APPROACH",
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
      "label": "Log the crossing",
      "playerLine": "I crossed the spar marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the spar marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "DESK: Your wake crossed the spar marker at refinery approach. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "DESK checks the bearing before clearing the channel.",
      "The spar has a serial someone still loves.",
      "The refinery approach hums at one level. Your throttle is not it."
    ],
    "work": "DESK: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. DESK watched its light settle back on bearing.",
      "c": "You left the mark. The spar buoy drifted through refinery approach."
    }
  }
});

export const encounterOrder = 535;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "refinery_approach",
    "twist": "k1",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SPAR ON THE REFINERY APPROACH",
  "primaryLine": "DESK: Your wake crossed the spar marker at refinery approach. Log it or clear it.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. DESK watched its light settle back on bearing.",
    "c": "You left the mark. The spar buoy drifted through refinery approach."
  }
});
