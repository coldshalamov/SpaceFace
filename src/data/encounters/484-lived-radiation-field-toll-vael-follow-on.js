// GASKET ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_toll_vael_follow_on",
  "title": "GASKET ON THE RADIATION FIELD",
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
      "label": "Pay the count",
      "playerLine": "VAEL, I will pay for the gasket and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the gasket count before I enter radiation field."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the gasket; clear my hull from radiation field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": true,
    "hail": "VAEL: The gasket is due at radiation field. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "VAEL counts the queue by hull, not by promise.",
      "The gasket has a serial someone still loves.",
      "Full burn changes the distance, not how radiation field sounds."
    ],
    "work": "VAEL: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Count cleared. The gasket crossed radiation field under your name.",
      "b": "Dispute logged. VAEL kept the original count intact.",
      "c": "Declined. The gasket stays on their side of radiation field."
    }
  }
});

export const encounterOrder = 484;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "radiation_field",
    "twist": "follow_on",
    "actor": "faction_vael"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GASKET ON THE RADIATION FIELD",
  "primaryLine": "VAEL: The gasket is due at radiation field. Pay, dispute, or keep moving.",
  "factionId": "faction_vael",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The gasket crossed radiation field under your name.",
    "b": "Dispute logged. VAEL kept the original count intact.",
    "c": "Declined. The gasket stays on their side of radiation field."
  }
});
