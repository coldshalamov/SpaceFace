// ADDENDUM ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_trade_none_admirers",
  "title": "ADDENDUM ON THE RADIATION FIELD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BUOY 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BUOY 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lot",
      "playerLine": "I will take the addendum if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the addendum across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the addendum off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "BUOY: The addendum is the whole lot. radiation field has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "BUOY weighs the seal before looking at the buyer.",
      "The addendum has a serial someone still loves.",
      "The radiation field hums at one level. Your throttle is not it."
    ],
    "work": "BUOY: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. BUOY wrote the smaller number by hand.",
      "c": "You passed. Their addendum goes back under the tarp."
    }
  }
});

export const encounterOrder = 554;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "radiation_field",
    "twist": "admirers",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ADDENDUM ON THE RADIATION FIELD",
  "primaryLine": "BUOY: The addendum is the whole lot. radiation field has room to bargain.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. BUOY wrote the smaller number by hand.",
    "c": "You passed. Their addendum goes back under the tarp."
  }
});
