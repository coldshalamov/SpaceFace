// KETTLE ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_mining_belt_archive_patrol_lawman_depth",
  "title": "KETTLE ON THE MINING BELT",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "WARD 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I will read the kettle plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the kettle in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "KETTLE",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "WARD: The kettle carries a name at mining belt. Read it without adding one.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "WARD reads the date before reading the name.",
      "The kettle has a serial someone still loves.",
      "Full burn changes the distance, not how mining belt sounds."
    ],
    "work": "WARD: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. WARD left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at mining belt."
    }
  }
});

export const encounterOrder = 480;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "mining_belt",
    "twist": "depth",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "KETTLE ON THE MINING BELT",
  "primaryLine": "WARD: The kettle carries a name at mining belt. Read it without adding one.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. WARD left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at mining belt."
  }
});
