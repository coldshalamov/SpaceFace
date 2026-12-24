// HYMN ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_escort_reach_admirers",
  "title": "HYMN ON THE TRADE LANE",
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
      "label": "Take the lead",
      "playerLine": "I will take the lead and keep the hymn in my wake."
    },
    {
      "id": "b",
      "label": "Cover the flank",
      "playerLine": "I can cover the outside while your slow hull crosses."
    },
    {
      "id": "c",
      "label": "Leave the escort",
      "playerLine": "I cannot escort this run. Keep the hymn on course."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "SLIP: Keep the hymn behind your drive through trade lane. No passing.",
    "lines": [
      "The escort beacon has been taped over at the wrong end.",
      "SLIP checks the trailing lamp before calling the lead clear.",
      "The hymn has a serial someone still loves.",
      "The trade lane sounds the same at idle or at full burn."
    ],
    "work": "SLIP: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Lead taken. The escorted hull kept its lamps behind yours.",
      "b": "Flank clear. No second signal followed the crossing.",
      "c": "You left. SLIP kept the hymn on the marked course."
    }
  }
});

export const encounterOrder = 546;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "trade_lane",
    "twist": "admirers",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "HYMN ON THE TRADE LANE",
  "primaryLine": "SLIP: Keep the hymn behind your drive through trade lane. No passing.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lead taken. The escorted hull kept its lamps behind yours.",
    "b": "Flank clear. No second signal followed the crossing.",
    "c": "You left. SLIP kept the hymn on the marked course."
  }
});
