// CASKET ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_trade_free_none",
  "title": "CASKET ON THE NEBULA FOG",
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
      "label": "Take the lot",
      "playerLine": "I will take the casket if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the casket across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the casket off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "NELL: The casket is the whole lot. nebula fog has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "NELL weighs the seal before looking at the buyer.",
      "The casket has a serial someone still loves.",
      "Boost all you like; nebula fog keeps its own volume."
    ],
    "work": "NELL: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. NELL wrote the smaller number by hand.",
      "c": "You passed. Their casket goes back under the tarp."
    }
  }
});

export const encounterOrder = 541;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "nebula_fog",
    "twist": "none",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CASKET ON THE NEBULA FOG",
  "primaryLine": "NELL: The casket is the whole lot. nebula fog has room to bargain.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. NELL wrote the smaller number by hand.",
    "c": "You passed. Their casket goes back under the tarp."
  }
});
