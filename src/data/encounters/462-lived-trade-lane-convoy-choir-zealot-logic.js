// FILTER ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_convoy_choir_zealot_logic",
  "title": "FILTER ON THE TRADE LANE",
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
      "label": "Take rear watch",
      "playerLine": "I will take the rear and count every convoy lamp."
    },
    {
      "id": "b",
      "label": "Open a lane",
      "playerLine": "I can clear the trade lane crossing for the last hull."
    },
    {
      "id": "c",
      "label": "Let them pass",
      "playerLine": "I am not joining. Keep the filter inside your formation."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "CANTOR: The filter rides with this convoy through trade lane. Hold formation.",
    "lines": [
      "The convoy keeps one empty slot for a hull that never came.",
      "CANTOR calls each lamp by position, not by name.",
      "The filter has a serial someone still loves.",
      "Full burn changes the distance, not how trade lane sounds."
    ],
    "work": "CANTOR: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Rear watch held. Every lamp came through in the same order.",
      "b": "Lane opened. The last hull passed without spending its reserve.",
      "c": "You let them pass. The filter stayed in convoy."
    }
  }
});

export const encounterOrder = 462;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "trade_lane",
    "twist": "logic",
    "actor": "choir_zealot"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "FILTER ON THE TRADE LANE",
  "primaryLine": "CANTOR: The filter rides with this convoy through trade lane. Hold formation.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Rear watch held. Every lamp came through in the same order.",
    "b": "Lane opened. The last hull passed without spending its reserve.",
    "c": "You let them pass. The filter stayed in convoy."
  }
});
