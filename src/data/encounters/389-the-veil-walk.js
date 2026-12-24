// VEIL WALK — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "veil_walk",
  "title": "VEIL WALK",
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
      "label": "Escort the last voice",
      "playerLine": "I have the last voice."
    },
    {
      "id": "b",
      "label": "Parallel outside",
      "playerLine": "Paralleling."
    },
    {
      "id": "c",
      "label": "Jump the hymn",
      "playerLine": "Jumping the hymn."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "CANTOR: The fog takes order. Half burn. Pass outside the voices.",
    "lines": [
      "Pilgrims at half burn. The hymn is the formation.",
      "Jumping a hymn is a kind of cut."
    ],
    "work": "CANTOR: Holding. The work decides when it is done.",
    "spoken": {
      "a": "The verse exits the fog together.",
      "b": "You stayed outside the voices. They still made it.",
      "c": "One voice short. The fog kept a name."
    }
  }
});

export const encounterOrder = 389;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "nebula_fog",
    "twist": "none",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VEIL WALK",
  "primaryLine": "CANTOR: The fog takes order. Half burn. Pass outside the voices.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The verse exits the fog together.",
    "b": "You stayed outside the voices. They still made it.",
    "c": "One voice short. The fog kept a name."
  }
});
