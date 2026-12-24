// MANIFEST ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_derelict_field_anomaly_archive_admirers",
  "title": "MANIFEST ON THE DERELICT FIELD",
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
      "label": "Circle to the far side of the hull",
      "playerLine": "I cross a hundred-twenty of your flank to the far side, inside the band at Derelict Field."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 30 cr, then close in slow",
      "playerLine": "Take 30 cr, ARCHIVIST — send the relief to Derelict Field; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, ARCHIVIST — my hull is leaving Derelict Field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "hail": "ARCHIVIST: The manifest signal repeats from Derelict Field. Do not answer its second voice. — MANIFEST ON THE DERELICT FIELD.",
    "silentBeats": 4,
    "work": "ARCHIVIST: Circle us — start one side, cross a hundred-twenty through to the other, between a hundred and a hundred-sixty of us. — MANIFEST ON THE DERELICT FIELD.",
    "physical": {
      "isToll": false,
      "grantA": 48,
      "chargeB": 30,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "oppositeSides",
          "of": "hull_0",
          "min": 100,
          "max": 160,
          "travel": 120
        }
      ],
      "bSteps": [
        {
          "kind": "meet",
          "of": "hull_0",
          "dist": 60,
          "maxSpeed": 5,
          "holdS": 2
        }
      ],
      "timeout": {
        "a": "ARCHIVIST: Time ran out on the work ask — MANIFEST ON THE DERELICT FIELD. Nothing owed either way — the lane forgets it.",
        "b": "ARCHIVIST: The 30 cr stays spent — the relief still runs on your credit at Derelict Field; the close-in just never came — MANIFEST ON THE DERELICT FIELD.",
        "c": "ARCHIVIST: Time ran out on the work ask — MANIFEST ON THE DERELICT FIELD. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 412;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "derelict_field",
    "twist": "admirers",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "MANIFEST ON THE DERELICT FIELD",
  "primaryLine": "ARCHIVIST: The manifest signal repeats from Derelict Field. Do not answer its second voice.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "You crossed to the hull's far side inside the band at Derelict Field. — MANIFEST ON THE DERELICT FIELD.",
    "b": "30 cr funded the relief call — ARCHIVIST sends the shift at Derelict Field on your credit. — MANIFEST ON THE DERELICT FIELD.",
    "c": "You left Derelict Field. The work stayed with the crew that owned it. — MANIFEST ON THE DERELICT FIELD."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "sides",
    "hasProp": false
  }
});
