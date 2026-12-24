// SATCHEL ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_yard_free_none",
  "title": "SATCHEL ON THE TRADE LANE",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the tool",
      "playerLine": "I will take the satchel tool and finish the loose bracket."
    },
    {
      "id": "b",
      "label": "Call relief",
      "playerLine": "Send the next shift before the yard light goes dark."
    },
    {
      "id": "c",
      "label": "Leave the shift",
      "playerLine": "I cannot stay. Leave the satchel for the next crew."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "NELL: The satchel needs a hand at trade lane. The shift is already short.",
    "lines": [
      "The work light marks one empty station on the bench.",
      "NELL records the tool before recording the delay.",
      "The satchel has a serial someone still loves.",
      "The trade lane hums at one level. Your throttle is not it."
    ],
    "work": "NELL: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Bracket seated. The work light held through the last turn.",
      "b": "Relief called. NELL kept the tool on the bench.",
      "c": "You left. The unfinished satchel stayed inside the yard line."
    }
  }
});

export const encounterOrder = 518;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "trade_lane",
    "twist": "none",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SATCHEL ON THE TRADE LANE",
  "primaryLine": "NELL: The satchel needs a hand at trade lane. The shift is already short.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Bracket seated. The work light held through the last turn.",
    "b": "Relief called. NELL kept the tool on the bench.",
    "c": "You left. The unfinished satchel stayed inside the yard line."
  }
});
