// MANIFEST ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_archive_understory_depth",
  "title": "MANIFEST ON THE TRADE LANE",
  "factionId": "faction_understory",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SABLE 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SABLE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I will read the manifest plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; names are not the whole record."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I will not alter it. Leave the manifest in the archive."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "SABLE: The manifest carries a name at trade lane. Read it without adding one.",
    "lines": [
      "The archive keeps a space where a crew count should be.",
      "SABLE reads the date before reading the name.",
      "The manifest has a serial someone still loves.",
      "The trade lane hums at one level. Your throttle is not it."
    ],
    "work": "SABLE: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Name read once. The plate gives no second line.",
      "b": "Record copied. SABLE left the blank field blank.",
      "c": "You left the plate. Its lettering stayed at trade lane."
    }
  }
});

export const encounterOrder = 532;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "trade_lane",
    "twist": "depth",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "MANIFEST ON THE TRADE LANE",
  "primaryLine": "SABLE: The manifest carries a name at trade lane. Read it without adding one.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. SABLE left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at trade lane."
  }
});
