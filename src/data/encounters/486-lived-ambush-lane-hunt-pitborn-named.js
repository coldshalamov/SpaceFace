// HYMN ON THE AMBUSH LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_ambush_lane_hunt_pitborn_named",
  "title": "HYMN ON THE AMBUSH LANE",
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
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Track the mark",
      "playerLine": "I will follow the hymn trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep ambush lane clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "PIT: We found the hymn trail crossing ambush lane. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "PIT reads each empty square before moving the scope.",
      "The hymn has a serial someone still loves.",
      "Nobody in ambush lane looks up for engine noise."
    ],
    "work": "PIT: No hurry in this berth. Hold.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. PIT kept the original search lead.",
      "c": "You left. The hymn trail kept crossing ambush lane."
    }
  }
});

export const encounterOrder = 486;
export const trigger = deepFreeze(livedTrigger(spec.id, "ambush_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "ambush_lane",
    "twist": "named",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "HYMN ON THE AMBUSH LANE",
  "primaryLine": "PIT: We found the hymn trail crossing ambush lane. Stay outside it.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. PIT kept the original search lead.",
    "c": "You left. The hymn trail kept crossing ambush lane."
  }
});
