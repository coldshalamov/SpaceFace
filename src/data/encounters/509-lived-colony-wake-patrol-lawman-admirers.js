// ASH ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_colony_wake_patrol_lawman_admirers",
  "title": "ASH ON THE COLONY",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "WARD 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Log the crossing",
      "playerLine": "I crossed the ash marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the ash marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "WARD: Your wake crossed the ash marker at colony. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "WARD checks the bearing before clearing the channel.",
      "The ash has a serial someone still loves.",
      "Boost all you like; colony keeps its own volume."
    ],
    "work": "WARD: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. WARD watched its light settle back on bearing.",
      "c": "You left the mark. The ash buoy drifted through colony."
    }
  }
});

export const encounterOrder = 509;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "colony",
    "twist": "admirers",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ASH ON THE COLONY",
  "primaryLine": "WARD: Your wake crossed the ash marker at colony. Log it or clear it.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. WARD watched its light settle back on bearing.",
    "c": "You left the mark. The ash buoy drifted through colony."
  }
});
