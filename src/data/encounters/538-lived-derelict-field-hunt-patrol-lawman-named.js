// PIN ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_derelict_field_hunt_patrol_lawman_named",
  "title": "PIN ON THE DERELICT FIELD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "WARD 1"
    },
    {
      "role": "hull_1",
      "archetype": "patrol_lawman",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "WARD 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Track the mark",
      "playerLine": "I will follow the pin trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep derelict field clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "WARD: We found the pin trail crossing derelict field. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "WARD reads each empty square before moving the scope.",
      "The pin has a serial someone still loves.",
      "The noise in derelict field was running before your drive."
    ],
    "work": "WARD: Holding. The work decides when it is done.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. WARD kept the original search lead.",
      "c": "You left. The pin trail kept crossing derelict field."
    }
  }
});

export const encounterOrder = 538;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "derelict_field",
    "twist": "named",
    "actor": "patrol_lawman"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PIN ON THE DERELICT FIELD",
  "primaryLine": "WARD: We found the pin trail crossing derelict field. Stay outside it.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. WARD kept the original search lead.",
    "c": "You left. The pin trail kept crossing derelict field."
  }
});
