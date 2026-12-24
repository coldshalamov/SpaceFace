// CASKET ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_toll_choir_none",
  "title": "CASKET ON THE CIVILIAN CORE",
  "factionId": "faction_choir",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "CANTOR, I will pay for the casket and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the casket count before I enter civilian core."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the casket; clear my hull from civilian core."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": true,
    "hail": "CANTOR: The casket is due at civilian core. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "CANTOR counts the queue by hull, not by promise.",
      "The casket has a serial someone still loves.",
      "Nobody in civilian core looks up for engine noise."
    ],
    "interstitial": "The hull ahead is paying in clipped coin and a long apology.",
    "work": "CANTOR: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Count cleared. The casket crossed civilian core under your name.",
      "b": "Dispute logged. CANTOR kept the original count intact.",
      "c": "Declined. The casket stays on their side of civilian core."
    }
  }
});

export const encounterOrder = 391;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "civilian_core",
    "twist": "none",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CASKET ON THE CIVILIAN CORE",
  "primaryLine": "CANTOR: The casket is due at civilian core. Pay, dispute, or keep moving.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The casket crossed civilian core under your name.",
    "b": "Dispute logged. CANTOR kept the original count intact.",
    "c": "Declined. The casket stays on their side of civilian core."
  }
});
