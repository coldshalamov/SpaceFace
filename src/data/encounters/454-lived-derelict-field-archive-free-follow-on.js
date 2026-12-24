// GASKET ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_archive_free_follow_on",
  "title": "GASKET ON THE DERELICT FIELD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I will read the gasket plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the gasket in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "NELL: The gasket carries a name at derelict field. Read it without adding one.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "NELL reads the date before reading the name.",
      "The gasket has a serial someone still loves.",
      "The noise in derelict field was running before your drive."
    ],
    "work": "NELL: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. NELL left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at derelict field."
    }
  }
});

export const encounterOrder = 454;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "derelict_field",
    "twist": "follow_on",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GASKET ON THE DERELICT FIELD",
  "primaryLine": "NELL: The gasket carries a name at derelict field. Read it without adding one.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. NELL left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at derelict field."
  }
});
