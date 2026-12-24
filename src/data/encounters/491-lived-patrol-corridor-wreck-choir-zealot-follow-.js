// SCOOP ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_wreck_choir_zealot_follow_on",
  "title": "SCOOP ON THE PATROL CORRIDOR",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the plate",
      "playerLine": "I will read the scoop plate before anyone starts the tow."
    },
    {
      "id": "b",
      "label": "Hold the wreck",
      "playerLine": "I can hold the wreck clear while you check the registry."
    },
    {
      "id": "c",
      "label": "Leave it drifting",
      "playerLine": "I am leaving it here. Keep the scoop out of my route."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CANTOR: The scoop is stamped on a wreck at patrol corridor. Do not cut yet.",
    "lines": [
      "The hull number stops halfway through the last digit.",
      "CANTOR keeps the cutting torch pointed at the deck.",
      "The scoop has a serial someone still loves.",
      "The patrol corridor hums at one level. Your throttle is not it."
    ],
    "work": "CANTOR: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Plate read. The registry lists a shift, not a final owner.",
      "b": "Wreck held. The next registry pass can happen without drift.",
      "c": "You left it. The scoop keeps its slow turn at patrol corridor."
    }
  }
});

export const encounterOrder = 491;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "patrol_corridor",
    "twist": "follow_on",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SCOOP ON THE PATROL CORRIDOR",
  "primaryLine": "CANTOR: The scoop is stamped on a wreck at patrol corridor. Do not cut yet.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Plate read. The registry lists a shift, not a final owner.",
    "b": "Wreck held. The next registry pass can happen without drift.",
    "c": "You left it. The scoop keeps its slow turn at patrol corridor."
  }
});
