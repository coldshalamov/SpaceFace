// GASKET ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_anomaly_pitborn_follow_on",
  "title": "GASKET ON THE PLANETARY MASS",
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
      "playerLine": "Put the first gasket trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the gasket signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "PIT: The gasket signal repeats from planetary mass. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "PIT keeps the receiver muted between each pass.",
      "The gasket has a serial someone still loves.",
      "The planetary mass hums at one level. Your throttle is not it."
    ],
    "work": "PIT: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. PIT found the same missing interval.",
      "c": "You left it unread. The signal stayed at planetary mass."
    }
  }
});

export const encounterOrder = 544;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "planetary_mass",
    "twist": "follow_on",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "GASKET ON THE PLANETARY MASS",
  "primaryLine": "PIT: The gasket signal repeats from planetary mass. Do not answer its second voice.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. PIT found the same missing interval.",
    "c": "You left it unread. The signal stayed at planetary mass."
  }
});
