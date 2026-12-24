// CASKET ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_patrol_reach_none",
  "title": "CASKET ON THE OUTLAW ZONE",
  "factionId": "faction_reach",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SLIP 1"
    },
    {
      "role": "hull_1",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SLIP 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the casket against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, SLIP; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving outlaw zone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "SLIP: Hold at outlaw zone. The casket is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "SLIP marks the stop before the scanner warms.",
      "The casket has a serial someone still loves.",
      "The noise in outlaw zone was running before your drive."
    ],
    "interstitial": "The patrol checks its own mirror twice before it checks your hold.",
    "work": "SLIP: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Scan complete. The casket remains in the same place.",
      "b": "Question filed. SLIP has to answer it next shift.",
      "c": "You left. The patrol kept its route through outlaw zone."
    }
  }
});

export const encounterOrder = 511;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "outlaw_zone",
    "twist": "none",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CASKET ON THE OUTLAW ZONE",
  "primaryLine": "SLIP: Hold at outlaw zone. The casket is not on your manifest.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The casket remains in the same place.",
    "b": "Question filed. SLIP has to answer it next shift.",
    "c": "You left. The patrol kept its route through outlaw zone."
  }
});
