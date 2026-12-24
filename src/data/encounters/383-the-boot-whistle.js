// BOOT WHISTLE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "boot_whistle",
  "title": "BOOT WHISTLE",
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
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Kill the flash",
      "playerLine": "Killing the flash."
    },
    {
      "id": "b",
      "label": "Log it false",
      "playerLine": "Logging false."
    },
    {
      "id": "c",
      "label": "Search anyway",
      "playerLine": "Searching anyway."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "SLIP: Weigh-slip says distress. Boot says joke. Pick the real number.",
    "lines": [
      "Red-white is a boot on a drum, not a hull breach.",
      "Reach will not thank you for either choice."
    ],
    "work": "SLIP: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "The boot stays. The number goes quiet.",
      "b": "Logged false. The drum keeps time.",
      "c": "You searched. The joke had no body in it."
    }
  }
});

export const encounterOrder = 383;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "ambush_lane",
    "twist": "none",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BOOT WHISTLE",
  "primaryLine": "SLIP: Weigh-slip says distress. Boot says joke. Pick the real number.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The boot stays. The number goes quiet.",
    "b": "Logged false. The drum keeps time.",
    "c": "You searched. The joke had no body in it."
  }
});
