// KETTLE ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_toll_helix_depth",
  "title": "KETTLE ON THE DERELICT FIELD",
  "factionId": "faction_helix",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": 0,
      "dz": 0,
      "scanLabel": "HX-12 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": -150,
      "dz": 90,
      "scanLabel": "HX-12 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "HX-12, I will pay for the kettle and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the kettle count before I enter derelict field."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the kettle; clear my hull from derelict field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": true,
    "hail": "HX-12 — VARIANCE FILE OPEN. KETTLE IS IN THE LANE. NO ACTION REQUIRED.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "HX-12 counts the queue by hull, not by promise.",
      "The kettle has a serial someone still loves.",
      "The derelict field hums at one level. Your throttle is not it."
    ],
    "work": "HX-12: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Count cleared. The kettle crossed derelict field under your name.",
      "b": "Dispute logged. HX-12 kept the original count intact.",
      "c": "Declined. The kettle stays on their side of derelict field."
    }
  }
});

export const encounterOrder = 510;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "derelict_field",
    "twist": "depth",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "KETTLE ON THE DERELICT FIELD",
  "primaryLine": "HX-12 — VARIANCE FILE OPEN. KETTLE IS IN THE LANE. NO ACTION REQUIRED.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The kettle crossed derelict field under your name.",
    "b": "Dispute logged. HX-12 kept the original count intact.",
    "c": "Declined. The kettle stays on their side of derelict field."
  }
});
