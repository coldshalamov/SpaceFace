// PIN ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_trade_mts_named",
  "title": "PIN ON THE TRADE LANE",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lot",
      "playerLine": "I will take the pin if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the pin across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the pin off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "DESK: The pin is the whole lot. trade lane has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "DESK weighs the seal before looking at the buyer.",
      "The pin has a serial someone still loves.",
      "Boost all you like; trade lane keeps its own volume."
    ],
    "interstitial": "A second pin on the board has been marked sold three times this hour.",
    "work": "DESK: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. DESK wrote the smaller number by hand.",
      "c": "You passed. Their pin goes back under the tarp."
    }
  }
});

export const encounterOrder = 448;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "trade_lane",
    "twist": "named",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PIN ON THE TRADE LANE",
  "primaryLine": "DESK: The pin is the whole lot. trade lane has room to bargain.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. DESK wrote the smaller number by hand.",
    "c": "You passed. Their pin goes back under the tarp."
  }
});
