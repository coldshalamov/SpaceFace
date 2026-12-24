// TAG ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_patrol_mule_trader_k1",
  "title": "TAG ON THE RADIATION FIELD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "MOSS 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "MOSS 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the tag against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, MOSS; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving radiation field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "MOSS: Hold at radiation field. The tag is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "MOSS marks the stop before the scanner warms.",
      "The tag has a serial someone still loves.",
      "Full burn changes the distance, not how radiation field sounds."
    ],
    "work": "MOSS: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Scan complete. The tag remains in the same place.",
      "b": "Question filed. MOSS has to answer it next shift.",
      "c": "You left. The patrol kept its route through radiation field."
    }
  }
});

export const encounterOrder = 498;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "radiation_field",
    "twist": "k1",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "TAG ON THE RADIATION FIELD",
  "primaryLine": "MOSS: Hold at radiation field. The tag is not on your manifest.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The tag remains in the same place.",
    "b": "Question filed. MOSS has to answer it next shift.",
    "c": "You left. The patrol kept its route through radiation field."
  }
});
