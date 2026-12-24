// FILE CLOSED, CREW NOT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "file_closed_crew",
  "title": "FILE CLOSED, CREW NOT",
  "factionId": "faction_helix",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": 0,
      "dz": 0,
      "scanLabel": "HX-19 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": -150,
      "dz": 90,
      "scanLabel": "HX-19 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Join the slow file",
      "playerLine": "Joining the file."
    },
    {
      "id": "b",
      "label": "Name the missing",
      "playerLine": "Naming the missing."
    },
    {
      "id": "c",
      "label": "Let it close wrong",
      "playerLine": "Close it wrong."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "HX-19 — VARIANCE FILE CLOSED. CREW COUNT DOES NOT MATCH. DO NOT RESOLVE.",
    "lines": [
      "A closure parade whose headcount disagrees with the door.",
      "Do not resolve is an order, not a mood."
    ],
    "work": "HX-19: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "You joined. Paper stays shut. A bunk does not.",
      "b": "You named them. The file did not reopen. The bunk did.",
      "c": "Closed wrong. Helix will keep the discrepancy as a souvenir."
    }
  }
});

export const encounterOrder = 388;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "patrol_corridor",
    "twist": "none",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "FILE CLOSED, CREW NOT",
  "primaryLine": "HX-19 — VARIANCE FILE CLOSED. CREW COUNT DOES NOT MATCH. DO NOT RESOLVE.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You joined. Paper stays shut. A bunk does not.",
    "b": "You named them. The file did not reopen. The bunk did.",
    "c": "Closed wrong. Helix will keep the discrepancy as a souvenir."
  }
});
