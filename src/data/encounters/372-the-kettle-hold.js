// KETTLE HOLD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "cold_kettle",
  "title": "KETTLE HOLD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BRACK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BRACK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the mug",
      "playerLine": "I'll take the mug."
    },
    {
      "id": "b",
      "label": "Wave the slot through",
      "playerLine": "The slot can move."
    },
    {
      "id": "c",
      "label": "Hold clear",
      "playerLine": "I'll hold outside."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "BRACK: Kettle's on. Pass now, pass dry.",
    "lines": [
      "The mug is chipped on the station side.",
      "Nobody files a kill for hot water."
    ],
    "work": "BRACK: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Neighbor for a minute. The kettle outranks the slot.",
      "b": "You waved them through. The kettle still sings.",
      "c": "You held clear. Weather, not a boarding."
    }
  }
});

export const encounterOrder = 372;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "civilian_core",
    "twist": "none",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "stranger": {
    "sectorId": "sector_tethys_junction",
    "at": {
      "x": 420,
      "z": -180
    },
    "noticeR": 700,
    "minSimS": 0
  },
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "KETTLE HOLD",
  "primaryLine": "BRACK: Kettle's on. Pass now, pass dry.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Neighbor for a minute. The kettle outranks the slot.",
    "b": "You waved them through. The kettle still sings.",
    "c": "You held clear. Weather, not a boarding."
  }
});
