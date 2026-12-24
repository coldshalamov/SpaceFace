// STAMP ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_patrol_fulfillment_literalized",
  "title": "STAMP ON THE TRADE LANE",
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
      "playerLine": "I am holding. Read the stamp against my manifest."
    },
    {
      "id": "b",
      "label": "File a question",
      "playerLine": "Log the stop, DISPATCH; I want the rule in writing."
    },
    {
      "id": "c",
      "label": "Leave the lane",
      "playerLine": "I decline the scan. My hull is leaving trade lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "DISPATCH: Hold at trade lane. The stamp is not on your manifest.",
    "lines": [
      "The patrol has one working lamp and no spare explanation.",
      "DISPATCH marks the stop before the scanner warms.",
      "The stamp has a serial someone still loves.",
      "Full burn changes the distance, not how trade lane sounds."
    ],
    "work": "DISPATCH: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Scan complete. The stamp remains in the same place.",
      "b": "Question filed. DISPATCH has to answer it next shift.",
      "c": "You left. The patrol kept its route through trade lane."
    }
  }
});

export const encounterOrder = 392;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "trade_lane",
    "twist": "literalized",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "STAMP ON THE TRADE LANE",
  "primaryLine": "DISPATCH: Hold at trade lane. The stamp is not on your manifest.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Scan complete. The stamp remains in the same place.",
    "b": "Question filed. DISPATCH has to answer it next shift.",
    "c": "You left. The patrol kept its route through trade lane."
  }
});
