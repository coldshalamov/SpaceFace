// BELL ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_wake_understory_admirers",
  "title": "BELL ON THE PATROL CORRIDOR",
  "factionId": "faction_understory",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SABLE 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SABLE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Log the crossing",
      "playerLine": "I crossed the bell marker. Put my hull on the record."
    },
    {
      "id": "b",
      "label": "Reset the marker",
      "playerLine": "I can reset the buoy before another wake hits it."
    },
    {
      "id": "c",
      "label": "Leave the mark",
      "playerLine": "I will not file it. Leave the bell marker where it drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "SABLE: Your wake crossed the bell marker at patrol corridor. Log it or clear it.",
    "lines": [
      "The buoy records the wake long after the water has gone quiet.",
      "SABLE checks the bearing before clearing the channel.",
      "The bell has a serial someone still loves.",
      "Nobody in patrol corridor looks up for engine noise."
    ],
    "work": "SABLE: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Crossing logged. The wake line is now attached to your hull.",
      "b": "Marker reset. SABLE watched its light settle back on bearing.",
      "c": "You left the mark. The bell buoy drifted through patrol corridor."
    }
  }
});

export const encounterOrder = 561;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "patrol_corridor",
    "twist": "admirers",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BELL ON THE PATROL CORRIDOR",
  "primaryLine": "SABLE: Your wake crossed the bell marker at patrol corridor. Log it or clear it.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Crossing logged. The wake line is now attached to your hull.",
    "b": "Marker reset. SABLE watched its light settle back on bearing.",
    "c": "You left the mark. The bell buoy drifted through patrol corridor."
  }
});
