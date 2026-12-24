// SLED ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_archive_helix_named",
  "title": "SLED ON THE CIVILIAN CORE",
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
      "label": "Read the name",
      "playerLine": "I will read the sled plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the sled in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "HX-12 — VARIANCE FILE OPEN. SLED IS IN THE LANE. NO ACTION REQUIRED.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "HX-12 reads the date before reading the name.",
      "The sled has a serial someone still loves.",
      "The noise in civilian core was running before your drive."
    ],
    "work": "HX-12: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. HX-12 left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at civilian core."
    }
  }
});

export const encounterOrder = 545;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "civilian_core",
    "twist": "named",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLED ON THE CIVILIAN CORE",
  "primaryLine": "HX-12 — VARIANCE FILE OPEN. SLED IS IN THE LANE. NO ACTION REQUIRED.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. HX-12 left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at civilian core."
  }
});
