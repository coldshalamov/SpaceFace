// VISOR ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_colony_toll_dmc_named",
  "title": "VISOR ON THE COLONY",
  "factionId": "faction_dmc",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": 0,
      "dz": 0,
      "scanLabel": "FOREMAN 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": -150,
      "dz": 90,
      "scanLabel": "FOREMAN 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "FOREMAN, I will pay for the visor and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the visor count before I enter colony."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the visor; clear my hull from colony."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": true,
    "hail": "FOREMAN: The visor is due at colony. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "FOREMAN counts the queue by hull, not by promise.",
      "The visor has a serial someone still loves.",
      "Full burn changes the distance, not how colony sounds."
    ],
    "work": "FOREMAN: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Count cleared. The visor crossed colony under your name.",
      "b": "Dispute logged. FOREMAN kept the original count intact.",
      "c": "Declined. The visor stays on their side of colony."
    }
  }
});

export const encounterOrder = 523;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "colony",
    "twist": "named",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VISOR ON THE COLONY",
  "primaryLine": "FOREMAN: The visor is due at colony. Pay, dispute, or keep moving.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The visor crossed colony under your name.",
    "b": "Dispute logged. FOREMAN kept the original count intact.",
    "c": "Declined. The visor stays on their side of colony."
  }
});
