// SLED ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_patrol_choir_zealot_logic",
  "title": "SLED ON THE NEBULA FOG",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the sled against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, CANTOR; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving nebula fog."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "CANTOR: Hold at nebula fog. The sled is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "CANTOR marks the stop before the scanner warms.",
      "The sled has a serial someone still loves.",
      "The nebula fog sounds the same at idle or at full burn."
    ],
    "work": "CANTOR: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Scan complete. The sled remains in the same place.",
      "b": "Question filed. CANTOR has to answer it next shift.",
      "c": "You left. The patrol kept its route through nebula fog."
    }
  }
});

export const encounterOrder = 485;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "nebula_fog",
    "twist": "logic",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLED ON THE NEBULA FOG",
  "primaryLine": "CANTOR: Hold at nebula fog. The sled is not on your manifest.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The sled remains in the same place.",
    "b": "Question filed. CANTOR has to answer it next shift.",
    "c": "You left. The patrol kept its route through nebula fog."
  }
});
