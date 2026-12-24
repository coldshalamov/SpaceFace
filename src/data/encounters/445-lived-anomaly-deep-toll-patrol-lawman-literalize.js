// SPAR ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_toll_patrol_lawman_literalized",
  "title": "SPAR ON THE ANOMALY DEEP",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "WARD 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "WARD, I will pay for the spar and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the spar count before I enter anomaly deep."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the spar; clear my hull from anomaly deep."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": true,
    "hail": "WARD: The spar is due at anomaly deep. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "WARD counts the queue by hull, not by promise.",
      "The spar has a serial someone still loves.",
      "The anomaly deep hums at one level. Your throttle is not it."
    ],
    "work": "WARD: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Count cleared. The spar crossed anomaly deep under your name.",
      "b": "Dispute logged. WARD kept the original count intact.",
      "c": "Declined. The spar stays on their side of anomaly deep."
    }
  }
});

export const encounterOrder = 445;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "anomaly_deep",
    "twist": "literalized",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SPAR ON THE ANOMALY DEEP",
  "primaryLine": "WARD: The spar is due at anomaly deep. Pay, dispute, or keep moving.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The spar crossed anomaly deep under your name.",
    "b": "Dispute logged. WARD kept the original count intact.",
    "c": "Declined. The spar stays on their side of anomaly deep."
  }
});
