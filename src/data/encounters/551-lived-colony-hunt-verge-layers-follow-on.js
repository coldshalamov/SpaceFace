// SCOOP ON THE COLONY — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_colony_hunt_verge_layers_follow_on",
  "title": "SCOOP ON THE COLONY",
  "factionId": "faction_verge_layers",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VERGE 1"
    },
    {
      "role": "hull_1",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VERGE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Track the mark",
      "playerLine": "I will follow the scoop trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep colony clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "hail": "VERGE: We found the scoop trail crossing colony. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "VERGE reads each empty square before moving the scope.",
      "The scoop has a serial someone still loves.",
      "Boost all you like; colony keeps its own volume."
    ],
    "work": "VERGE: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. VERGE kept the original search lead.",
      "c": "You left. The scoop trail kept crossing colony."
    }
  }
});

export const encounterOrder = 551;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "colony",
    "twist": "follow_on",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SCOOP ON THE COLONY",
  "primaryLine": "VERGE: We found the scoop trail crossing colony. Stay outside it.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. VERGE kept the original search lead.",
    "c": "You left. The scoop trail kept crossing colony."
  }
});
