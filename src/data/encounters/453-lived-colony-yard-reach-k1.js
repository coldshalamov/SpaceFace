// BOOT ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_colony_yard_reach_k1",
  "title": "BOOT ON THE COLONY",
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
      "label": "Take the tool",
      "playerLine": "I will take the boot tool and finish the loose bracket."
    },
    {
      "id": "b",
      "label": "Call relief",
      "playerLine": "Send the next shift before the yard light goes dark."
    },
    {
      "id": "c",
      "label": "Leave the shift",
      "playerLine": "I cannot stay. Leave the boot for the next crew."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "SLIP: The boot needs a hand at colony. The shift is already short.",
    "lines": [
      "The work light marks one empty station on the bench.",
      "SLIP records the tool before recording the delay.",
      "The boot has a serial someone still loves.",
      "The colony sounds the same at idle or at full burn."
    ],
    "work": "SLIP: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Bracket seated. The work light held through the last turn.",
      "b": "Relief called. SLIP kept the tool on the bench.",
      "c": "You left. The unfinished boot stayed inside the yard line."
    }
  }
});

export const encounterOrder = 453;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "colony",
    "twist": "k1",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BOOT ON THE COLONY",
  "primaryLine": "SLIP: The boot needs a hand at colony. The shift is already short.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Bracket seated. The work light held through the last turn.",
    "b": "Relief called. SLIP kept the tool on the bench.",
    "c": "You left. The unfinished boot stayed inside the yard line."
  }
});
