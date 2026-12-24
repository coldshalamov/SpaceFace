// PLAQUE ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_anomaly_vael_k1",
  "title": "PLAQUE ON THE TRADE LANE",
  "factionId": "faction_vael",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VAEL 1"
    },
    {
      "role": "hull_1",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VAEL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Record the return",
      "playerLine": "I will record one return and keep the transmitter closed."
    },
    {
      "id": "b",
      "label": "Compare the traces",
      "playerLine": "Put the first plaque trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the plaque signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "VAEL: The plaque signal repeats from trade lane. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "VAEL keeps the receiver muted between each pass.",
      "The plaque has a serial someone still loves.",
      "Boost all you like; trade lane keeps its own volume."
    ],
    "work": "VAEL: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. VAEL found the same missing interval.",
      "c": "You left it unread. The signal stayed at trade lane."
    }
  }
});

export const encounterOrder = 490;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "trade_lane",
    "twist": "k1",
    "actor": "faction_vael"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PLAQUE ON THE TRADE LANE",
  "primaryLine": "VAEL: The plaque signal repeats from trade lane. Do not answer its second voice.",
  "factionId": "faction_vael",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. VAEL found the same missing interval.",
    "c": "You left it unread. The signal stayed at trade lane."
  }
});
