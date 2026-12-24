// SATCHEL ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_ambush_lane_toll_verge_layers_depth",
  "title": "SATCHEL ON THE AMBUSH LANE",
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
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "VERGE, I will pay for the satchel and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the satchel count before I enter ambush lane."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the satchel; clear my hull from ambush lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": true,
    "hail": "VERGE: The satchel is due at ambush lane. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "VERGE counts the queue by hull, not by promise.",
      "The satchel has a serial someone still loves.",
      "The ambush lane hums at one level. Your throttle is not it."
    ],
    "work": "VERGE: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Count cleared. The satchel crossed ambush lane under your name.",
      "b": "Dispute logged. VERGE kept the original count intact.",
      "c": "Declined. The satchel stays on their side of ambush lane."
    }
  }
});

export const encounterOrder = 458;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "ambush_lane",
    "twist": "depth",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SATCHEL ON THE AMBUSH LANE",
  "primaryLine": "VERGE: The satchel is due at ambush lane. Pay, dispute, or keep moving.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The satchel crossed ambush lane under your name.",
    "b": "Dispute logged. VERGE kept the original count intact.",
    "c": "Declined. The satchel stays on their side of ambush lane."
  }
});
