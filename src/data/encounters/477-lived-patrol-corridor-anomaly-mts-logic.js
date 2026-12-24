// GEL ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_anomaly_mts_logic",
  "title": "GEL ON THE PATROL CORRIDOR",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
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
      "playerLine": "Put the first gel trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the gel signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "DESK: The gel signal repeats from patrol corridor. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "DESK keeps the receiver muted between each pass.",
      "The gel has a serial someone still loves.",
      "The noise in patrol corridor was running before your drive."
    ],
    "work": "DESK: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. DESK found the same missing interval.",
      "c": "You left it unread. The signal stayed at patrol corridor."
    }
  }
});

export const encounterOrder = 477;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "patrol_corridor",
    "twist": "logic",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GEL ON THE PATROL CORRIDOR",
  "primaryLine": "DESK: The gel signal repeats from patrol corridor. Do not answer its second voice.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. DESK found the same missing interval.",
    "c": "You left it unread. The signal stayed at patrol corridor."
  }
});
