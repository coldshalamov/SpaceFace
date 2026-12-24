// BERTH VOWS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "berth_vows",
  "title": "BERTH VOWS",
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
    },
    {
      "role": "hull_2",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 160,
      "dz": 70,
      "scanLabel": "CANTOR 3"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Witness the berth",
      "playerLine": "I witness the berth."
    },
    {
      "id": "b",
      "label": "Keep the lane clear",
      "playerLine": "I'll keep the outside."
    },
    {
      "id": "c",
      "label": "Decline the circle",
      "playerLine": "Not my vow."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CANTOR: Two hulls. One berth. The Choir observes. Hold, or the lane does.",
    "lines": [
      "They asked for quiet thrust, not a sermon.",
      "The berth number is painted twice."
    ],
    "work": "CANTOR: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Vow logged. The berth has two names for one shift.",
      "b": "The lane stayed a lane. The berth still married.",
      "c": "You declined. The circle closed without you."
    }
  }
});

export const encounterOrder = 373;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "civilian_core",
    "twist": "named",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BERTH VOWS",
  "primaryLine": "CANTOR: Two hulls. One berth. The Choir observes. Hold, or the lane does.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Vow logged. The berth has two names for one shift.",
    "b": "The lane stayed a lane. The berth still married.",
    "c": "You declined. The circle closed without you."
  }
});
