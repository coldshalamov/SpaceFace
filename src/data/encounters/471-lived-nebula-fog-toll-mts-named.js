// BELL ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_toll_mts_named",
  "title": "BELL ON THE NEBULA FOG",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "DESK, I will pay for the bell and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the bell count before I enter nebula fog."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the bell; clear my hull from nebula fog."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": true,
    "hail": "DESK: The bell is due at nebula fog. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "DESK counts the queue by hull, not by promise.",
      "The bell has a serial someone still loves.",
      "Full burn changes the distance, not how nebula fog sounds."
    ],
    "work": "DESK: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Count cleared. The bell crossed nebula fog under your name.",
      "b": "Dispute logged. DESK kept the original count intact.",
      "c": "Declined. The bell stays on their side of nebula fog."
    }
  }
});

export const encounterOrder = 471;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "nebula_fog",
    "twist": "named",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BELL ON THE NEBULA FOG",
  "primaryLine": "DESK: The bell is due at nebula fog. Pay, dispute, or keep moving.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The bell crossed nebula fog under your name.",
    "b": "Dispute logged. DESK kept the original count intact.",
    "c": "Declined. The bell stays on their side of nebula fog."
  }
});
