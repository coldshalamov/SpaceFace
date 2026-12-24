// DENT ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_patrol_helix_k1",
  "title": "DENT ON THE PLANETARY MASS",
  "factionId": "faction_helix",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": 0,
      "dz": 0,
      "scanLabel": "HX-12 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": -150,
      "dz": 90,
      "scanLabel": "HX-12 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the dent against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, HX-12; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving planetary mass."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "HX-12 — VARIANCE FILE OPEN. DENT IS IN THE LANE. NO ACTION REQUIRED.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "HX-12 marks the stop before the scanner warms.",
      "The dent has a serial someone still loves.",
      "The planetary mass sounds the same at idle or at full burn."
    ],
    "work": "HX-12: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Scan complete. The dent remains in the same place.",
      "b": "Question filed. HX-12 has to answer it next shift.",
      "c": "You left. The patrol kept its route through planetary mass."
    }
  }
});

export const encounterOrder = 446;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "planetary_mass",
    "twist": "k1",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "DENT ON THE PLANETARY MASS",
  "primaryLine": "HX-12 — VARIANCE FILE OPEN. DENT IS IN THE LANE. NO ACTION REQUIRED.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The dent remains in the same place.",
    "b": "Question filed. HX-12 has to answer it next shift.",
    "c": "You left. The patrol kept its route through planetary mass."
  }
});
