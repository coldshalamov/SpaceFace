// PLAQUE ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_escort_choir_zealot_k1",
  "title": "PLAQUE ON THE BORDER CHECKPOINT",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lead",
      "playerLine": "I will take the lead and keep the plaque in my wake."
    },
    {
      "id": "b",
      "label": "Cover the flank",
      "playerLine": "I can cover the outside while your slow hull crosses."
    },
    {
      "id": "c",
      "label": "Leave the escort",
      "playerLine": "I cannot escort this run. Keep the plaque on course."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "CANTOR: Keep the plaque behind your drive through border checkpoint. No passing.",
    "lines": [
      "The escort beacon has been taped over at the wrong end.",
      "CANTOR checks the trailing lamp before calling the lead clear.",
      "The plaque has a serial someone still loves.",
      "Boost all you like; border checkpoint keeps its own volume."
    ],
    "work": "CANTOR: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Lead taken. The escorted hull kept its lamps behind yours.",
      "b": "Flank clear. No second signal followed the crossing.",
      "c": "You left. CANTOR kept the plaque on the marked course."
    }
  }
});

export const encounterOrder = 520;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "border_checkpoint",
    "twist": "k1",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PLAQUE ON THE BORDER CHECKPOINT",
  "primaryLine": "CANTOR: Keep the plaque behind your drive through border checkpoint. No passing.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lead taken. The escorted hull kept its lamps behind yours.",
    "b": "Flank clear. No second signal followed the crossing.",
    "c": "You left. CANTOR kept the plaque on the marked course."
  }
});
