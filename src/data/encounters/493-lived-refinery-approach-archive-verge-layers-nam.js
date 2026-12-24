// VISOR ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_archive_verge_layers_named",
  "title": "VISOR ON THE REFINERY APPROACH",
  "factionId": "faction_verge_layers",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VERGE 1"
    },
    {
      "role": "hull_1",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VERGE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I will read the visor plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the visor in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "VERGE: The visor carries a name at refinery approach. Read it without adding one.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "VERGE reads the date before reading the name.",
      "The visor has a serial someone still loves.",
      "Boost all you like; refinery approach keeps its own volume."
    ],
    "work": "VERGE: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. VERGE left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at refinery approach."
    }
  }
});

export const encounterOrder = 493;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "refinery_approach",
    "twist": "named",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VISOR ON THE REFINERY APPROACH",
  "primaryLine": "VERGE: The visor carries a name at refinery approach. Read it without adding one.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. VERGE left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at refinery approach."
  }
});
