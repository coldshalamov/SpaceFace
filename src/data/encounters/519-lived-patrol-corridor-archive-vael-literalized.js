// RIBBON ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_archive_vael_literalized",
  "title": "RIBBON ON THE PATROL CORRIDOR",
  "factionId": "faction_vael",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VAEL 1"
    },
    {
      "role": "hull_1",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VAEL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I will read the ribbon plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the ribbon in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "VAEL: The ribbon carries a name at patrol corridor. Read it without adding one.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "VAEL reads the date before reading the name.",
      "The ribbon has a serial someone still loves.",
      "The noise in patrol corridor was running before your drive."
    ],
    "work": "VAEL: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. VAEL left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at patrol corridor."
    }
  }
});

export const encounterOrder = 519;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "patrol_corridor",
    "twist": "literalized",
    "actor": "faction_vael"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "RIBBON ON THE PATROL CORRIDOR",
  "primaryLine": "VAEL: The ribbon carries a name at patrol corridor. Read it without adding one.",
  "factionId": "faction_vael",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. VAEL left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at patrol corridor."
  }
});
