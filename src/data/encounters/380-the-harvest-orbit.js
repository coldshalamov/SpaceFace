// HARVEST ORBIT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "harvest_orbit",
  "title": "HARVEST ORBIT",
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
      "label": "Join the circle",
      "playerLine": "Joining."
    },
    {
      "id": "b",
      "label": "Orbit outside",
      "playerLine": "Outside the circle."
    },
    {
      "id": "c",
      "label": "Cut through",
      "playerLine": "Cutting through."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "CANTOR: One turn for the crop. Join the circle. Do not cut it.",
    "lines": [
      "The crop is thin. The turn is not optional.",
      "Cutting the circle is how feuds start here."
    ],
    "work": "CANTOR: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "The crop got its turn. You were in the circle.",
      "b": "You orbited outside. The chord held.",
      "c": "A chord broken. The barge still turns, angrier."
    }
  }
});

export const encounterOrder = 380;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "colony",
    "twist": "none",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "HARVEST ORBIT",
  "primaryLine": "CANTOR: One turn for the crop. Join the circle. Do not cut it.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The crop got its turn. You were in the circle.",
    "b": "You orbited outside. The chord held.",
    "c": "A chord broken. The barge still turns, angrier."
  }
});
