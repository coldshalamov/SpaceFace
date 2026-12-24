// RIBBON ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_anomaly_pitborn_none",
  "title": "RIBBON ON THE OUTLAW ZONE",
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
      "label": "Record the return",
      "playerLine": "I will record one return and keep the transmitter closed."
    },
    {
      "id": "b",
      "label": "Compare the traces",
      "playerLine": "Put the first ribbon trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the ribbon signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "PIT: The ribbon signal repeats from outlaw zone. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "PIT keeps the receiver muted between each pass.",
      "The ribbon has a serial someone still loves.",
      "The noise in outlaw zone was running before your drive."
    ],
    "work": "PIT: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. PIT found the same missing interval.",
      "c": "You left it unread. The signal stayed at outlaw zone."
    }
  }
});

export const encounterOrder = 399;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "outlaw_zone",
    "twist": "none",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "RIBBON ON THE OUTLAW ZONE",
  "primaryLine": "PIT: The ribbon signal repeats from outlaw zone. Do not answer its second voice.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. PIT found the same missing interval.",
    "c": "You left it unread. The signal stayed at outlaw zone."
  }
});
