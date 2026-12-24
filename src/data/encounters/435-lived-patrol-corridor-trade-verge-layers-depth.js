// CRADLE ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_trade_verge_layers_depth",
  "title": "CRADLE ON THE PATROL CORRIDOR",
  "factionId": "faction_verge_layers",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VERGE 1"
    },
    {
      "role": "hull_1",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VERGE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lot",
      "playerLine": "I will take the cradle if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the cradle across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the cradle off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "VERGE: The cradle is the whole lot. patrol corridor has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "VERGE weighs the seal before looking at the buyer.",
      "The cradle has a serial someone still loves.",
      "Full burn changes the distance, not how patrol corridor sounds."
    ],
    "work": "VERGE: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. VERGE wrote the smaller number by hand.",
      "c": "You passed. Their cradle goes back under the tarp."
    }
  }
});

export const encounterOrder = 435;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "patrol_corridor",
    "twist": "depth",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CRADLE ON THE PATROL CORRIDOR",
  "primaryLine": "VERGE: The cradle is the whole lot. patrol corridor has room to bargain.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. VERGE wrote the smaller number by hand.",
    "c": "You passed. Their cradle goes back under the tarp."
  }
});
