// PLAQUE ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_hunt_scn_literalized",
  "title": "PLAQUE ON THE PLANETARY MASS",
  "factionId": "faction_scn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CLERK 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_scn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CLERK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Track the mark",
      "playerLine": "I will follow the plaque trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep planetary mass clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CLERK: We found the plaque trail crossing planetary mass. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "CLERK reads each empty square before moving the scope.",
      "The plaque has a serial someone still loves.",
      "Nobody in planetary mass looks up for engine noise."
    ],
    "work": "CLERK: No hurry in this berth. Hold.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. CLERK kept the original search lead.",
      "c": "You left. The plaque trail kept crossing planetary mass."
    }
  }
});

export const encounterOrder = 460;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "planetary_mass",
    "twist": "literalized",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PLAQUE ON THE PLANETARY MASS",
  "primaryLine": "CLERK: We found the plaque trail crossing planetary mass. Stay outside it.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. CLERK kept the original search lead.",
    "c": "You left. The plaque trail kept crossing planetary mass."
  }
});
