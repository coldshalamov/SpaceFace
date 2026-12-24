// GEL ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_colony_patrol_fulfillment_logic",
  "title": "GEL ON THE COLONY",
  "factionId": "faction_fulfillment",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DISPATCH 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DISPATCH 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the scan",
      "playerLine": "I am holding. Read the gel against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, DISPATCH; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving colony."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "DISPATCH: Hold at colony. The gel is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "DISPATCH marks the stop before the scanner warms.",
      "The gel has a serial someone still loves.",
      "Full burn changes the distance, not how colony sounds."
    ],
    "work": "DISPATCH: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Scan complete. The gel remains in the same place.",
      "b": "Question filed. DISPATCH has to answer it next shift.",
      "c": "You left. The patrol kept its route through colony."
    }
  }
});

export const encounterOrder = 537;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "colony",
    "twist": "logic",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GEL ON THE COLONY",
  "primaryLine": "DISPATCH: Hold at colony. The gel is not on your manifest.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The gel remains in the same place.",
    "b": "Question filed. DISPATCH has to answer it next shift.",
    "c": "You left. The patrol kept its route through colony."
  }
});
