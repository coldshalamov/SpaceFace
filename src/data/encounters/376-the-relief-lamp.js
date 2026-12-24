// RELIEF LAMP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "relief_lamp",
  "title": "RELIEF LAMP",
  "factionId": "faction_dmc",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": 0,
      "dz": 0,
      "scanLabel": "FOREMAN 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": -150,
      "dz": 90,
      "scanLabel": "FOREMAN 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lamp",
      "playerLine": "Lamp's mine."
    },
    {
      "id": "b",
      "label": "Make them wait",
      "playerLine": "Hold the cone."
    },
    {
      "id": "c",
      "label": "Fly the cone",
      "playerLine": "I'm through."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "FOREMAN: Lamp's yours. Cone stays red till you say. I ain't staying for pretty.",
    "lines": [
      "The offgoing hull is already unlatched.",
      "Pretty is not a shift change."
    ],
    "work": "FOREMAN: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Relief owns the face. The red cone finally dies.",
      "b": "They waited. The cone stayed honest.",
      "c": "You flew it. The cone belongs to a stranger again."
    }
  }
});

export const encounterOrder = 376;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "refinery_approach",
    "twist": "none",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "stranger": {
    "sectorId": "sector_vesta_forge",
    "at": {
      "x": -60,
      "z": 60
    },
    "noticeR": 700,
    "minSimS": 0
  },
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "RELIEF LAMP",
  "primaryLine": "FOREMAN: Lamp's yours. Cone stays red till you say. I ain't staying for pretty.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Relief owns the face. The red cone finally dies.",
    "b": "They waited. The cone stayed honest.",
    "c": "You flew it. The cone belongs to a stranger again."
  }
});
