// DARK CONES — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "dark_cones",
  "title": "DARK CONES",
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
    },
    {
      "role": "hull_2",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": 160,
      "dz": 70,
      "scanLabel": "FOREMAN 3"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Hold outside",
      "playerLine": "Holding outside."
    },
    {
      "id": "b",
      "label": "Carry water",
      "playerLine": "I brought water."
    },
    {
      "id": "c",
      "label": "Cross a dark face",
      "playerLine": "Crossing."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "FOREMAN: Cones dark on purpose. Ore stays. You cut it, you cut us.",
    "lines": [
      "Work lamps are off. That is the picket.",
      "Ore in the face is not abandoned. It is refused."
    ],
    "work": "FOREMAN: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Faces stay uncut. You were not the incident.",
      "b": "Water across the dark. The strike drank.",
      "c": "You are the incident. The cones stay dark anyway."
    }
  }
});

export const encounterOrder = 381;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "mining_belt",
    "twist": "none",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "stranger": {
    "sectorId": "sector_ceres_belt",
    "at": {
      "x": 1000,
      "z": -540
    },
    "noticeR": 700,
    "minSimS": 0
  },
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "DARK CONES",
  "primaryLine": "FOREMAN: Cones dark on purpose. Ore stays. You cut it, you cut us.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Faces stay uncut. You were not the incident.",
    "b": "Water across the dark. The strike drank.",
    "c": "You are the incident. The cones stay dark anyway."
  }
});
