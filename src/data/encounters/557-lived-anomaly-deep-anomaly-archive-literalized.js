// PUCK ON THE ANOMALY DEEP — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_anomaly_deep_anomaly_archive_literalized",
  "title": "PUCK ON THE ANOMALY DEEP",
  "factionId": "faction_archive",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": 0,
      "dz": 0,
      "scanLabel": "ARCHIVIST 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": -150,
      "dz": 90,
      "scanLabel": "ARCHIVIST 2"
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
      "playerLine": "Put the first puck trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the puck signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "ARCHIVIST: The puck signal repeats from anomaly deep. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "ARCHIVIST keeps the receiver muted between each pass.",
      "The puck has a serial someone still loves.",
      "The noise in anomaly deep was running before your drive."
    ],
    "work": "ARCHIVIST: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. ARCHIVIST found the same missing interval.",
      "c": "You left it unread. The signal stayed at anomaly deep."
    }
  }
});

export const encounterOrder = 557;
export const trigger = deepFreeze(livedTrigger(spec.id, "anomaly_deep"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "anomaly_deep",
    "twist": "literalized",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PUCK ON THE ANOMALY DEEP",
  "primaryLine": "ARCHIVIST: The puck signal repeats from anomaly deep. Do not answer its second voice.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. ARCHIVIST found the same missing interval.",
    "c": "You left it unread. The signal stayed at anomaly deep."
  }
});
