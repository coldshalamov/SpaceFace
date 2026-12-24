// BOOT ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_wake_free_k1",
  "title": "BOOT ON THE OUTLAW ZONE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Log the crossing",
      "playerLine": "I crossed the boot marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the boot marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "NELL: Your wake crossed the boot marker at outlaw zone. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "NELL checks the bearing before clearing the channel.",
      "The boot has a serial someone still loves.",
      "The outlaw zone hums at one level. Your throttle is not it."
    ],
    "work": "NELL: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. NELL watched its light settle back on bearing.",
      "c": "You left the mark. The boot buoy drifted through outlaw zone."
    }
  }
});

export const encounterOrder = 483;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "outlaw_zone",
    "twist": "k1",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BOOT ON THE OUTLAW ZONE",
  "primaryLine": "NELL: Your wake crossed the boot marker at outlaw zone. Log it or clear it.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. NELL watched its light settle back on bearing.",
    "c": "You left the mark. The boot buoy drifted through outlaw zone."
  }
});
