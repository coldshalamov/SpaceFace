// WINCH ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_yard_mule_trader_logic",
  "title": "WINCH ON THE DERELICT FIELD",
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
      "label": "Take the tool",
      "playerLine": "I will take the winch tool and finish the loose bracket."
    },
    {
      "id": "b",
      "label": "Call relief",
      "playerLine": "Send the next shift before the yard light goes dark."
    },
    {
      "id": "c",
      "label": "Leave the shift",
      "playerLine": "I cannot stay. Leave the winch for the next crew."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "MOSS: The winch needs a hand at derelict field. The shift is already short.",
    "lines": [
      "The work light marks one empty station on the bench.",
      "MOSS records the tool before recording the delay.",
      "The winch has a serial someone still loves.",
      "The derelict field sounds the same at idle or at full burn."
    ],
    "work": "MOSS: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Bracket seated. The work light held through the last turn.",
      "b": "Relief called. MOSS kept the tool on the bench.",
      "c": "You left. The unfinished winch stayed inside the yard line."
    }
  }
});

export const encounterOrder = 440;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "derelict_field",
    "twist": "logic",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "WINCH ON THE DERELICT FIELD",
  "primaryLine": "MOSS: The winch needs a hand at derelict field. The shift is already short.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Bracket seated. The work light held through the last turn.",
    "b": "Relief called. MOSS kept the tool on the bench.",
    "c": "You left. The unfinished winch stayed inside the yard line."
  }
});
