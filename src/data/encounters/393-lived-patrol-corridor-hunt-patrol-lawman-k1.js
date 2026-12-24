// BOOT ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_hunt_patrol_lawman_k1",
  "title": "BOOT ON THE PATROL CORRIDOR",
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
      "label": "Track the mark",
      "playerLine": "I will follow the boot trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep patrol corridor clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "WARD: We found the boot trail crossing patrol corridor. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "WARD reads each empty square before moving the scope.",
      "The boot has a serial someone still loves.",
      "The patrol corridor hums at one level. Your throttle is not it."
    ],
    "work": "WARD: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. WARD kept the original search lead.",
      "c": "You left. The boot trail kept crossing patrol corridor."
    }
  }
});

export const encounterOrder = 393;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "patrol_corridor",
    "twist": "k1",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BOOT ON THE PATROL CORRIDOR",
  "primaryLine": "WARD: We found the boot trail crossing patrol corridor. Stay outside it.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. WARD kept the original search lead.",
    "c": "You left. The boot trail kept crossing patrol corridor."
  }
});
