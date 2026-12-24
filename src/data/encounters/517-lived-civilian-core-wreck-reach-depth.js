// CONE ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_wreck_reach_depth",
  "title": "CONE ON THE CIVILIAN CORE",
  "factionId": "faction_reach",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SLIP 1"
    },
    {
      "role": "hull_1",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SLIP 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the plate",
      "playerLine": "I will read the cone plate before anyone starts the tow."
    },
    {
      "id": "b",
      "label": "Hold the wreck",
      "playerLine": "I can hold the wreck clear while you check the registry."
    },
    {
      "id": "c",
      "label": "Leave it drifting",
      "playerLine": "I am leaving it here. Keep the cone out of my route."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "SLIP: The cone is stamped on a wreck at civilian core. Do not cut yet.",
    "lines": [
      "The hull number stops halfway through the last digit.",
      "SLIP keeps the cutting torch pointed at the deck.",
      "The cone has a serial someone still loves.",
      "Nobody in civilian core looks up for engine noise."
    ],
    "work": "SLIP: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Plate read. The registry lists a shift, not a final owner.",
      "b": "Wreck held. The next registry pass can happen without drift.",
      "c": "You left it. The cone keeps its slow turn at civilian core."
    }
  }
});

export const encounterOrder = 517;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "civilian_core",
    "twist": "depth",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CONE ON THE CIVILIAN CORE",
  "primaryLine": "SLIP: The cone is stamped on a wreck at civilian core. Do not cut yet.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Plate read. The registry lists a shift, not a final owner.",
    "b": "Wreck held. The next registry pass can happen without drift.",
    "c": "You left it. The cone keeps its slow turn at civilian core."
  }
});
