// SHADE ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_civilian_core_anomaly_understory_none",
  "title": "SHADE ON THE CIVILIAN CORE",
  "factionId": "faction_understory",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SABLE 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SABLE 2"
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
      "playerLine": "Put the first shade trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the shade signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "SABLE: The shade signal repeats from civilian core. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "SABLE keeps the receiver muted between each pass.",
      "The shade has a serial someone still loves.",
      "Nobody in civilian core looks up for engine noise."
    ],
    "work": "SABLE: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. SABLE found the same missing interval.",
      "c": "You left it unread. The signal stayed at civilian core."
    }
  }
});

export const encounterOrder = 503;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "civilian_core",
    "twist": "none",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SHADE ON THE CIVILIAN CORE",
  "primaryLine": "SABLE: The shade signal repeats from civilian core. Do not answer its second voice.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. SABLE found the same missing interval.",
    "c": "You left it unread. The signal stayed at civilian core."
  }
});
