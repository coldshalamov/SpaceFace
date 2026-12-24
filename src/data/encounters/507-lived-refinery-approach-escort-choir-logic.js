// GEL ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_escort_choir_logic",
  "title": "GEL ON THE REFINERY APPROACH",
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
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the lead",
      "playerLine": "I will take the lead and keep the gel in my wake."
    },
    {
      "id": "b",
      "label": "Cover the flank",
      "playerLine": "I can cover the outside while your slow hull crosses."
    },
    {
      "id": "c",
      "label": "Leave the escort",
      "playerLine": "I cannot escort this run. Keep the gel on course."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "CANTOR: Keep the gel behind your drive through refinery approach. No passing.",
    "lines": [
      "The escort beacon has been taped over at the wrong end.",
      "CANTOR checks the trailing lamp before calling the lead clear.",
      "The gel has a serial someone still loves.",
      "Full burn changes the distance, not how refinery approach sounds."
    ],
    "work": "CANTOR: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Lead taken. The escorted hull kept its lamps behind yours.",
      "b": "Flank clear. No second signal followed the crossing.",
      "c": "You left. CANTOR kept the gel on the marked course."
    }
  }
});

export const encounterOrder = 507;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "refinery_approach",
    "twist": "logic",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GEL ON THE REFINERY APPROACH",
  "primaryLine": "CANTOR: Keep the gel behind your drive through refinery approach. No passing.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lead taken. The escorted hull kept its lamps behind yours.",
    "b": "Flank clear. No second signal followed the crossing.",
    "c": "You left. CANTOR kept the gel on the marked course."
  }
});
