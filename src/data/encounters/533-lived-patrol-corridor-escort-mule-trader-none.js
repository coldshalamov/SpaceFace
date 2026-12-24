// SHADE ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_escort_mule_trader_none",
  "title": "SHADE ON THE PATROL CORRIDOR",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "MOSS 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "MOSS 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lead",
      "playerLine": "I will take the lead and keep the shade in my wake."
    },
    {
      "id": "b",
      "label": "Cover the flank",
      "playerLine": "I can cover the outside while your slow hull crosses."
    },
    {
      "id": "c",
      "label": "Leave the escort",
      "playerLine": "I cannot escort this run. Keep the shade on course."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "MOSS: Keep the shade behind your drive through patrol corridor. No passing.",
    "lines": [
      "The escort beacon has been taped over at the wrong end.",
      "MOSS checks the trailing lamp before calling the lead clear.",
      "The shade has a serial someone still loves.",
      "Nobody in patrol corridor looks up for engine noise."
    ],
    "work": "MOSS: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Lead taken. The escorted hull kept its lamps behind yours.",
      "b": "Flank clear. No second signal followed the crossing.",
      "c": "You left. MOSS kept the shade on the marked course."
    }
  }
});

export const encounterOrder = 533;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "patrol_corridor",
    "twist": "none",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SHADE ON THE PATROL CORRIDOR",
  "primaryLine": "MOSS: Keep the shade behind your drive through patrol corridor. No passing.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lead taken. The escorted hull kept its lamps behind yours.",
    "b": "Flank clear. No second signal followed the crossing.",
    "c": "You left. MOSS kept the shade on the marked course."
  }
});
