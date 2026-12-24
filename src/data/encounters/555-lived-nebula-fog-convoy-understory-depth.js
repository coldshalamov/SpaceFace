// CRADLE ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_convoy_understory_depth",
  "title": "CRADLE ON THE NEBULA FOG",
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
      "label": "Take rear watch",
      "playerLine": "I will take the rear and count every convoy lamp."
    },
    {
      "id": "b",
      "label": "Open a lane",
      "playerLine": "I can clear the nebula fog crossing for the last hull."
    },
    {
      "id": "c",
      "label": "Let them pass",
      "playerLine": "I am not joining. Keep the cradle inside your formation."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "SABLE: The cradle rides with this convoy through nebula fog. Hold formation.",
    "lines": [
      "The convoy keeps one empty slot for a hull that never came.",
      "SABLE calls each lamp by position, not by name.",
      "The cradle has a serial someone still loves.",
      "Boost all you like; nebula fog keeps its own volume."
    ],
    "interstitial": "The manifest counts eleven lamps in the convoy. The fog keeps count of twelve.",
    "work": "SABLE: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Rear watch held. Every lamp came through in the same order.",
      "b": "Lane opened. The last hull passed without spending its reserve.",
      "c": "You let them pass. The cradle stayed in convoy."
    }
  }
});

export const encounterOrder = 555;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "nebula_fog",
    "twist": "depth",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CRADLE ON THE NEBULA FOG",
  "primaryLine": "SABLE: The cradle rides with this convoy through nebula fog. Hold formation.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Rear watch held. Every lamp came through in the same order.",
    "b": "Lane opened. The last hull passed without spending its reserve.",
    "c": "You let them pass. The cradle stayed in convoy."
  }
});
