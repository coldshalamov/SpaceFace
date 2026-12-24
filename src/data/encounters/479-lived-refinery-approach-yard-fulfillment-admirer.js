// ASH ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_yard_fulfillment_admirers",
  "title": "ASH ON THE REFINERY APPROACH",
  "factionId": "faction_fulfillment",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DISPATCH 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DISPATCH 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the tool",
      "playerLine": "I will take the ash tool and finish the loose bracket."
    },
    {
      "id": "b",
      "label": "Call relief",
      "playerLine": "Send the next shift before the yard light goes dark."
    },
    {
      "id": "c",
      "label": "Leave the shift",
      "playerLine": "I cannot stay. Leave the ash for the next crew."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "DISPATCH: The ash needs a hand at refinery approach. The shift is already short.",
    "lines": [
      "The work light marks one empty station on the bench.",
      "DISPATCH records the tool before recording the delay.",
      "The ash has a serial someone still loves.",
      "Boost all you like; refinery approach keeps its own volume."
    ],
    "work": "DISPATCH: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Bracket seated. The work light held through the last turn.",
      "b": "Relief called. DISPATCH kept the tool on the bench.",
      "c": "You left. The unfinished ash stayed inside the yard line."
    }
  }
});

export const encounterOrder = 479;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "refinery_approach",
    "twist": "admirers",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ASH ON THE REFINERY APPROACH",
  "primaryLine": "DISPATCH: The ash needs a hand at refinery approach. The shift is already short.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Bracket seated. The work light held through the last turn.",
    "b": "Relief called. DISPATCH kept the tool on the bench.",
    "c": "You left. The unfinished ash stayed inside the yard line."
  }
});
