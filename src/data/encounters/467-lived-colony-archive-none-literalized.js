// PUCK ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_colony_archive_none_literalized",
  "title": "PUCK ON THE COLONY",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BUOY 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BUOY 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I will read the puck plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the puck in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "BUOY: The puck carries a name at colony. Read it without adding one.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "BUOY reads the date before reading the name.",
      "The puck has a serial someone still loves.",
      "The colony hums at one level. Your throttle is not it."
    ],
    "work": "BUOY: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. BUOY left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at colony."
    }
  }
});

export const encounterOrder = 467;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "colony",
    "twist": "literalized",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PUCK ON THE COLONY",
  "primaryLine": "BUOY: The puck carries a name at colony. Read it without adding one.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. BUOY left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at colony."
  }
});
