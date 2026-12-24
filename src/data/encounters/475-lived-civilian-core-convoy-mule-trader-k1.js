// SPAR ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_convoy_mule_trader_k1",
  "title": "SPAR ON THE CIVILIAN CORE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "MOSS 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "MOSS 2"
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
      "playerLine": "I can clear the civilian core crossing for the last hull."
    },
    {
      "id": "c",
      "label": "Let them pass",
      "playerLine": "I am not joining. Keep the spar inside your formation."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "MOSS: The spar rides with this convoy through civilian core. Hold formation.",
    "lines": [
      "The convoy keeps one empty slot for a hull that never came.",
      "MOSS calls each lamp by position, not by name.",
      "The spar has a serial someone still loves.",
      "The civilian core hums at one level. Your throttle is not it."
    ],
    "work": "MOSS: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Rear watch held. Every lamp came through in the same order.",
      "b": "Lane opened. The last hull passed without spending its reserve.",
      "c": "You let them pass. The spar stayed in convoy."
    }
  }
});

export const encounterOrder = 475;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "civilian_core",
    "twist": "k1",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SPAR ON THE CIVILIAN CORE",
  "primaryLine": "MOSS: The spar rides with this convoy through civilian core. Hold formation.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Rear watch held. Every lamp came through in the same order.",
    "b": "Lane opened. The last hull passed without spending its reserve.",
    "c": "You let them pass. The spar stayed in convoy."
  }
});
