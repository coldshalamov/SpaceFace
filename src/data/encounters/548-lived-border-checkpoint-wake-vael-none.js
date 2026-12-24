// SATCHEL ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_wake_vael_none",
  "title": "SATCHEL ON THE BORDER CHECKPOINT",
  "factionId": "faction_vael",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VAEL 1"
    },
    {
      "role": "hull_1",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VAEL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Log the crossing",
      "playerLine": "I crossed the satchel marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the satchel marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "VAEL: Your wake crossed the satchel marker at border checkpoint. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "VAEL checks the bearing before clearing the channel.",
      "The satchel has a serial someone still loves.",
      "The border checkpoint sounds the same at idle or at full burn."
    ],
    "work": "VAEL: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. VAEL watched its light settle back on bearing.",
      "c": "You left the mark. The satchel buoy drifted through border checkpoint."
    }
  }
});

export const encounterOrder = 548;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "border_checkpoint",
    "twist": "none",
    "actor": "faction_vael"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SATCHEL ON THE BORDER CHECKPOINT",
  "primaryLine": "VAEL: Your wake crossed the satchel marker at border checkpoint. Log it or clear it.",
  "factionId": "faction_vael",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. VAEL watched its light settle back on bearing.",
    "c": "You left the mark. The satchel buoy drifted through border checkpoint."
  }
});
