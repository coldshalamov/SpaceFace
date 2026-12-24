// ADDENDUM ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_patrol_scn_admirers",
  "title": "ADDENDUM ON THE DERELICT FIELD",
  "factionId": "faction_scn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CLERK 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CLERK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the addendum against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, CLERK; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving derelict field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "CLERK: Hold at derelict field. The addendum is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "CLERK marks the stop before the scanner warms.",
      "The addendum has a serial someone still loves.",
      "The noise in derelict field was running before your drive."
    ],
    "work": "CLERK: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Scan complete. The addendum remains in the same place.",
      "b": "Question filed. CLERK has to answer it next shift.",
      "c": "You left. The patrol kept its route through derelict field."
    }
  }
});

export const encounterOrder = 524;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "derelict_field",
    "twist": "admirers",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ADDENDUM ON THE DERELICT FIELD",
  "primaryLine": "CLERK: Hold at derelict field. The addendum is not on your manifest.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The addendum remains in the same place.",
    "b": "Question filed. CLERK has to answer it next shift.",
    "c": "You left. The patrol kept its route through derelict field."
  }
});
