// CONE ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_distress_verge_layers_admirers",
  "title": "CONE ON THE ANOMALY DEEP",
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
      "label": "Answer the call",
      "playerLine": "I have the cone call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of anomaly deep."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "VERGE: A distress call names the cone near anomaly deep. Answer or stand clear.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "VERGE leaves the rescue channel open after the call ends.",
      "The cone has a serial someone still loves.",
      "Full burn changes the distance, not how anomaly deep sounds."
    ],
    "work": "VERGE: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. VERGE took the caller through the marked gap.",
      "c": "You left. The cone call stayed open on their board."
    }
  }
});

export const encounterOrder = 487;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "anomaly_deep",
    "twist": "admirers",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CONE ON THE ANOMALY DEEP",
  "primaryLine": "VERGE: A distress call names the cone near anomaly deep. Answer or stand clear.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. VERGE took the caller through the marked gap.",
    "c": "You left. The cone call stayed open on their board."
  }
});
