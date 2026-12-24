// TAG ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_ambush_lane_trade_archive_k1",
  "title": "TAG ON THE AMBUSH LANE",
  "factionId": "faction_archive",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": 0,
      "dz": 0,
      "scanLabel": "ARCHIVIST 1"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lot",
      "playerLine": "I will take the tag if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the tag across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the tag off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "ARCHIVIST: The tag is the whole lot. ambush lane has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "ARCHIVIST weighs the seal before looking at the buyer.",
      "The tag has a serial someone still loves.",
      "The ambush lane hums at one level. Your throttle is not it."
    ],
    "work": "ARCHIVIST: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. ARCHIVIST wrote the smaller number by hand.",
      "c": "You passed. Their tag goes back under the tarp."
    }
  }
});

export const encounterOrder = 528;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "ambush_lane",
    "twist": "k1",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "TAG ON THE AMBUSH LANE",
  "primaryLine": "ARCHIVIST: The tag is the whole lot. ambush lane has room to bargain.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. ARCHIVIST wrote the smaller number by hand.",
    "c": "You passed. Their tag goes back under the tarp."
  }
});
