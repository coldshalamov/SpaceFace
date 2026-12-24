// MANIFEST ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_escort_mts_admirers",
  "title": "MANIFEST ON THE RADIATION FIELD",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lead",
      "playerLine": "I will take the lead and keep the manifest in my wake."
    },
    {
      "id": "b",
      "label": "Cover the flank",
      "playerLine": "I can cover the outside while your slow hull crosses."
    },
    {
      "id": "c",
      "label": "Leave the escort",
      "playerLine": "I cannot escort this run. Keep the manifest on course."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "DESK: Keep the manifest behind your drive through radiation field. No passing.",
    "lines": [
      "The escort beacon has been taped over at the wrong end.",
      "DESK checks the trailing lamp before calling the lead clear.",
      "The manifest has a serial someone still loves.",
      "The radiation field sounds the same at idle or at full burn."
    ],
    "work": "DESK: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Lead taken. The escorted hull kept its lamps behind yours.",
      "b": "Flank clear. No second signal followed the crossing.",
      "c": "You left. DESK kept the manifest on the marked course."
    }
  }
});

export const encounterOrder = 442;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "radiation_field",
    "twist": "admirers",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "MANIFEST ON THE RADIATION FIELD",
  "primaryLine": "DESK: Keep the manifest behind your drive through radiation field. No passing.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lead taken. The escorted hull kept its lamps behind yours.",
    "b": "Flank clear. No second signal followed the crossing.",
    "c": "You left. DESK kept the manifest on the marked course."
  }
});
