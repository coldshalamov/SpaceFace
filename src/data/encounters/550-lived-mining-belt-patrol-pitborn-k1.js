// PLAQUE ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_mining_belt_patrol_pitborn_k1",
  "title": "PLAQUE ON THE MINING BELT",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the plaque against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, PIT; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving mining belt."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "PLAQUE",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "PIT: Hold at mining belt. The plaque is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "PIT marks the stop before the scanner warms.",
      "The plaque has a serial someone still loves.",
      "The noise in mining belt was running before your drive."
    ],
    "work": "PIT: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Scan complete. The plaque remains in the same place.",
      "b": "Question filed. PIT has to answer it next shift.",
      "c": "You left. The patrol kept its route through mining belt."
    }
  }
});

export const encounterOrder = 550;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "mining_belt",
    "twist": "k1",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PLAQUE ON THE MINING BELT",
  "primaryLine": "PIT: Hold at mining belt. The plaque is not on your manifest.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The plaque remains in the same place.",
    "b": "Question filed. PIT has to answer it next shift.",
    "c": "You left. The patrol kept its route through mining belt."
  }
});
