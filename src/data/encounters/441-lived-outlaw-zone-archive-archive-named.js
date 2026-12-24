// BELL ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_archive_archive_named",
  "title": "BELL ON THE OUTLAW ZONE",
  "factionId": "faction_archive",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": 0,
      "dz": 0,
      "scanLabel": "ARCHIVIST 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": -150,
      "dz": 90,
      "scanLabel": "ARCHIVIST 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I will read the bell plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the bell in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "ARCHIVIST: The bell carries a name at outlaw zone. Read it without adding one.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "ARCHIVIST reads the date before reading the name.",
      "The bell has a serial someone still loves.",
      "Full burn changes the distance, not how outlaw zone sounds."
    ],
    "work": "ARCHIVIST: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. ARCHIVIST left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at outlaw zone."
    }
  }
});

export const encounterOrder = 441;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "outlaw_zone",
    "twist": "named",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BELL ON THE OUTLAW ZONE",
  "primaryLine": "ARCHIVIST: The bell carries a name at outlaw zone. Read it without adding one.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. ARCHIVIST left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at outlaw zone."
  }
});
