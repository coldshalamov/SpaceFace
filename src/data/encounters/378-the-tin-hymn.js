// TIN HYMN — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "tin_hymn",
  "title": "TIN HYMN",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIP 1"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Drop filters",
      "playerLine": "Filters for the pin."
    },
    {
      "id": "b",
      "label": "Listen one verse",
      "playerLine": "One verse."
    },
    {
      "id": "c",
      "label": "Dark the channel",
      "playerLine": "Dark it."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "PIP: No flag. I play the pin till somebody pays in filters or leaves.",
    "lines": [
      "Free captains do not invoice a hymn.",
      "The pin is a navigation mark, not a stage."
    ],
    "work": "PIP: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "The pin keeps a song. Your filter count dropped.",
      "b": "One verse. No debt.",
      "c": "Only the chevron. The channel is dark."
    }
  }
});

export const encounterOrder = 378;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "civilian_core",
    "twist": "none",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "stranger": {
    "sectorId": "sector_helios_prime",
    "at": {
      "x": 215,
      "z": -70
    },
    "noticeR": 700,
    "minSimS": 900
  },
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "TIN HYMN",
  "primaryLine": "PIP: No flag. I play the pin till somebody pays in filters or leaves.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The pin keeps a song. Your filter count dropped.",
    "b": "One verse. No debt.",
    "c": "Only the chevron. The channel is dark."
  }
});
