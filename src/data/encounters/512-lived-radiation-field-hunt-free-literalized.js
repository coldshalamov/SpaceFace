// STAMP ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_hunt_free_literalized",
  "title": "STAMP ON THE RADIATION FIELD",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Track the mark",
      "playerLine": "I will follow the stamp trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep radiation field clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "NELL: We found the stamp trail crossing radiation field. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "NELL reads each empty square before moving the scope.",
      "The stamp has a serial someone still loves.",
      "Full burn changes the distance, not how radiation field sounds."
    ],
    "work": "NELL: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. NELL kept the original search lead.",
      "c": "You left. The stamp trail kept crossing radiation field."
    }
  }
});

export const encounterOrder = 512;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "radiation_field",
    "twist": "literalized",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "STAMP ON THE RADIATION FIELD",
  "primaryLine": "NELL: We found the stamp trail crossing radiation field. Stay outside it.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. NELL kept the original search lead.",
    "c": "You left. The stamp trail kept crossing radiation field."
  }
});
