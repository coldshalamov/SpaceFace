// SLOT ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_ambush_lane_wake_fulfillment_none",
  "title": "SLOT ON THE AMBUSH LANE",
  "factionId": "faction_fulfillment",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DISPATCH 1"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Log the crossing",
      "playerLine": "I crossed the slot marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the slot marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "DISPATCH: Your wake crossed the slot marker at ambush lane. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "DISPATCH checks the bearing before clearing the channel.",
      "The slot has a serial someone still loves.",
      "The ambush lane hums at one level. Your throttle is not it."
    ],
    "work": "DISPATCH: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. DISPATCH watched its light settle back on bearing.",
      "c": "You left the mark. The slot buoy drifted through ambush lane."
    }
  }
});

export const encounterOrder = 444;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "ambush_lane",
    "twist": "none",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLOT ON THE AMBUSH LANE",
  "primaryLine": "DISPATCH: Your wake crossed the slot marker at ambush lane. Log it or clear it.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. DISPATCH watched its light settle back on bearing.",
    "c": "You left the mark. The slot buoy drifted through ambush lane."
  }
});
