// CAN ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_hunt_archive_follow_on",
  "title": "CAN ON THE NEBULA FOG",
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
      "label": "Track the mark",
      "playerLine": "I will follow the can trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep nebula fog clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "ARCHIVIST: We found the can trail crossing nebula fog. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "ARCHIVIST reads each empty square before moving the scope.",
      "The can has a serial someone still loves.",
      "The noise in nebula fog was running before your drive."
    ],
    "work": "ARCHIVIST: Holding. The work decides when it is done.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. ARCHIVIST kept the original search lead.",
      "c": "You left. The can trail kept crossing nebula fog."
    }
  }
});

export const encounterOrder = 499;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "nebula_fog",
    "twist": "follow_on",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CAN ON THE NEBULA FOG",
  "primaryLine": "ARCHIVIST: We found the can trail crossing nebula fog. Stay outside it.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. ARCHIVIST kept the original search lead.",
    "c": "You left. The can trail kept crossing nebula fog."
  }
});
