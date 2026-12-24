// SLED ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_trade_pitborn_logic",
  "title": "SLED ON THE ANOMALY DEEP",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lot",
      "playerLine": "I will take the sled if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the sled across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the sled off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "PIT: The sled is the whole lot. anomaly deep has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "PIT weighs the seal before looking at the buyer.",
      "The sled has a serial someone still loves.",
      "Full burn changes the distance, not how anomaly deep sounds."
    ],
    "work": "PIT: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. PIT wrote the smaller number by hand.",
      "c": "You passed. Their sled goes back under the tarp."
    }
  }
});

export const encounterOrder = 515;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "anomaly_deep",
    "twist": "logic",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLED ON THE ANOMALY DEEP",
  "primaryLine": "PIT: The sled is the whole lot. anomaly deep has room to bargain.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. PIT wrote the smaller number by hand.",
    "c": "You passed. Their sled goes back under the tarp."
  }
});
