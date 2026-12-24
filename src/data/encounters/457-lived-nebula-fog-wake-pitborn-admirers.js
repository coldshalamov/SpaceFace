// CONE ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_wake_pitborn_admirers",
  "title": "CONE ON THE NEBULA FOG",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Log the crossing",
      "playerLine": "I crossed the cone marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the cone marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "PIT: Your wake crossed the cone marker at nebula fog. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "PIT checks the bearing before clearing the channel.",
      "The cone has a serial someone still loves.",
      "The nebula fog hums at one level. Your throttle is not it."
    ],
    "work": "PIT: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. PIT watched its light settle back on bearing.",
      "c": "You left the mark. The cone buoy drifted through nebula fog."
    }
  }
});

export const encounterOrder = 457;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "nebula_fog",
    "twist": "admirers",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CONE ON THE NEBULA FOG",
  "primaryLine": "PIT: Your wake crossed the cone marker at nebula fog. Log it or clear it.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. PIT watched its light settle back on bearing.",
    "c": "You left the mark. The cone buoy drifted through nebula fog."
  }
});
