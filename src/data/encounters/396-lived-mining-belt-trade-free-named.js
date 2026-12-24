// HYMN ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_mining_belt_trade_free_named",
  "title": "HYMN ON THE MINING BELT",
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
      "playerLine": "I will take the hymn if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the hymn across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the hymn off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "HYMN",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "NELL: The hymn is the whole lot. mining belt has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "NELL weighs the seal before looking at the buyer.",
      "The hymn has a serial someone still loves.",
      "The mining belt sounds the same at idle or at full burn."
    ],
    "work": "NELL: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. NELL wrote the smaller number by hand.",
      "c": "You passed. Their hymn goes back under the tarp."
    }
  }
});

export const encounterOrder = 396;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "mining_belt",
    "twist": "named",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "HYMN ON THE MINING BELT",
  "primaryLine": "NELL: The hymn is the whole lot. mining belt has room to bargain.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. NELL wrote the smaller number by hand.",
    "c": "You passed. Their hymn goes back under the tarp."
  }
});
