// TAG ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_mining_belt_anomaly_none_k1",
  "title": "TAG ON THE MINING BELT",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BUOY 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BUOY 2"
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
      "playerLine": "Put the first tag trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the tag signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "TAG",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "BUOY: The tag signal repeats from mining belt. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "BUOY keeps the receiver muted between each pass.",
      "The tag has a serial someone still loves.",
      "The mining belt hums at one level. Your throttle is not it."
    ],
    "work": "BUOY: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. BUOY found the same missing interval.",
      "c": "You left it unread. The signal stayed at mining belt."
    }
  }
});

export const encounterOrder = 438;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "mining_belt",
    "twist": "k1",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "TAG ON THE MINING BELT",
  "primaryLine": "BUOY: The tag signal repeats from mining belt. Do not answer its second voice.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. BUOY found the same missing interval.",
    "c": "You left it unread. The signal stayed at mining belt."
  }
});
