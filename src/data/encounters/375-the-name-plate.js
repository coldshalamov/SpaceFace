// NAME PLATE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "name_plate",
  "title": "NAME PLATE",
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
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read JUNO",
      "playerLine": "Reading JUNO."
    },
    {
      "id": "b",
      "label": "Copy the shift",
      "playerLine": "Copying shift four."
    },
    {
      "id": "c",
      "label": "Leave the letters",
      "playerLine": "Leaving the letters."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "ARCHIVIST: The plate reads. The rock does not. Read, or leave the letters.",
    "lines": [
      "The plate is bolted where a beacon used to be.",
      "Archive does not invent the missing crew."
    ],
    "work": "ARCHIVIST: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "One name back in a mouth. JUNO, shift four.",
      "b": "The shift is copied. The rock stays mute.",
      "c": "Still only on metal."
    }
  }
});

export const encounterOrder = 375;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "derelict_field",
    "twist": "none",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "NAME PLATE",
  "primaryLine": "ARCHIVIST: The plate reads. The rock does not. Read, or leave the letters.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "One name back in a mouth. JUNO, shift four.",
    "b": "The shift is copied. The rock stays mute.",
    "c": "Still only on metal."
  }
});
