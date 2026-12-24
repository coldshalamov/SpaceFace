// RIBBON ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_toll_choir_zealot_literalized",
  "title": "RIBBON ON THE REFINERY APPROACH",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "CANTOR, I will pay for the ribbon and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the ribbon count before I enter refinery approach."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the ribbon; clear my hull from refinery approach."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": true,
    "hail": "CANTOR: The ribbon is due at refinery approach. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "CANTOR counts the queue by hull, not by promise.",
      "The ribbon has a serial someone still loves.",
      "The noise in refinery approach was running before your drive."
    ],
    "work": "CANTOR: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Count cleared. The ribbon crossed refinery approach under your name.",
      "b": "Dispute logged. CANTOR kept the original count intact.",
      "c": "Declined. The ribbon stays on their side of refinery approach."
    }
  }
});

export const encounterOrder = 549;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "refinery_approach",
    "twist": "literalized",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "RIBBON ON THE REFINERY APPROACH",
  "primaryLine": "CANTOR: The ribbon is due at refinery approach. Pay, dispute, or keep moving.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The ribbon crossed refinery approach under your name.",
    "b": "Dispute logged. CANTOR kept the original count intact.",
    "c": "Declined. The ribbon stays on their side of refinery approach."
  }
});
