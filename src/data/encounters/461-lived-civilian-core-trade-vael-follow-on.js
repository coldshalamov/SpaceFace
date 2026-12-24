// SCOOP ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_trade_vael_follow_on",
  "title": "SCOOP ON THE CIVILIAN CORE",
  "factionId": "faction_vael",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VAEL 1"
    },
    {
      "role": "hull_1",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VAEL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lot",
      "playerLine": "I will take the scoop if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the scoop across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the scoop off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "VAEL: The scoop is the whole lot. civilian core has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "VAEL weighs the seal before looking at the buyer.",
      "The scoop has a serial someone still loves.",
      "Full burn changes the distance, not how civilian core sounds."
    ],
    "work": "VAEL: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. VAEL wrote the smaller number by hand.",
      "c": "You passed. Their scoop goes back under the tarp."
    }
  }
});

export const encounterOrder = 461;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "civilian_core",
    "twist": "follow_on",
    "actor": "faction_vael"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SCOOP ON THE CIVILIAN CORE",
  "primaryLine": "VAEL: The scoop is the whole lot. civilian core has room to bargain.",
  "factionId": "faction_vael",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. VAEL wrote the smaller number by hand.",
    "c": "You passed. Their scoop goes back under the tarp."
  }
});
