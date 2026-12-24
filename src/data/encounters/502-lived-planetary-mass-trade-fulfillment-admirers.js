// MANIFEST ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_trade_fulfillment_admirers",
  "title": "MANIFEST ON THE PLANETARY MASS",
  "factionId": "faction_fulfillment",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DISPATCH 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DISPATCH 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lot",
      "playerLine": "I will take the manifest if the seal still reads clean."
    },
    {
      "id": "b",
      "label": "Change the terms",
      "playerLine": "Cut the price or split the manifest across both holds."
    },
    {
      "id": "c",
      "label": "Pass the trade",
      "playerLine": "No deal from me. Keep the manifest off my manifest."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "DISPATCH: The manifest is the whole lot. planetary mass has room to bargain.",
    "lines": [
      "The price is chalked on a panel that still has heat.",
      "DISPATCH weighs the seal before looking at the buyer.",
      "The manifest has a serial someone still loves.",
      "The noise in planetary mass was running before your drive."
    ],
    "work": "DISPATCH: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Lot transferred. The seal stayed legible through the handoff.",
      "b": "Terms changed. DISPATCH wrote the smaller number by hand.",
      "c": "You passed. Their manifest goes back under the tarp."
    }
  }
});

export const encounterOrder = 502;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "planetary_mass",
    "twist": "admirers",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "MANIFEST ON THE PLANETARY MASS",
  "primaryLine": "DISPATCH: The manifest is the whole lot. planetary mass has room to bargain.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lot transferred. The seal stayed legible through the handoff.",
    "b": "Terms changed. DISPATCH wrote the smaller number by hand.",
    "c": "You passed. Their manifest goes back under the tarp."
  }
});
