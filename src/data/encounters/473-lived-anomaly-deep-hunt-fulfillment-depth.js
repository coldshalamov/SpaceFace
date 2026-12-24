// SHADE ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_hunt_fulfillment_depth",
  "title": "SHADE ON THE ANOMALY DEEP",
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
      "label": "Track the mark",
      "playerLine": "I will follow the shade trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep anomaly deep clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "DISPATCH: We found the shade trail crossing anomaly deep. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "DISPATCH reads each empty square before moving the scope.",
      "The shade has a serial someone still loves.",
      "The noise in anomaly deep was running before your drive."
    ],
    "work": "DISPATCH: Holding. The work decides when it is done.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. DISPATCH kept the original search lead.",
      "c": "You left. The shade trail kept crossing anomaly deep."
    }
  }
});

export const encounterOrder = 473;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "anomaly_deep",
    "twist": "depth",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SHADE ON THE ANOMALY DEEP",
  "primaryLine": "DISPATCH: We found the shade trail crossing anomaly deep. Stay outside it.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. DISPATCH kept the original search lead.",
    "c": "You left. The shade trail kept crossing anomaly deep."
  }
});
