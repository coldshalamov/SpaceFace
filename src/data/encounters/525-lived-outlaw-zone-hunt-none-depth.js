// CRADLE ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_hunt_none_depth",
  "title": "CRADLE ON THE OUTLAW ZONE",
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
      "label": "Track the mark",
      "playerLine": "I will follow the cradle trail, slow and outside your line."
    },
    {
      "id": "b",
      "label": "Share the bearing",
      "playerLine": "Send me the last bearing before the mark went cold."
    },
    {
      "id": "c",
      "label": "Leave the search",
      "playerLine": "I am not joining this hunt. Keep outlaw zone clear."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "BUOY: We found the cradle trail crossing outlaw zone. Stay outside it.",
    "lines": [
      "The search grid has a gap where the old beacon failed.",
      "BUOY reads each empty square before moving the scope.",
      "The cradle has a serial someone still loves.",
      "The outlaw zone sounds the same at idle or at full burn."
    ],
    "work": "BUOY: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "The mark held. Your bearing put the trail back together.",
      "b": "Bearing shared. BUOY kept the original search lead.",
      "c": "You left. The cradle trail kept crossing outlaw zone."
    }
  }
});

export const encounterOrder = 525;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "hunt",
    "place": "outlaw_zone",
    "twist": "depth",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CRADLE ON THE OUTLAW ZONE",
  "primaryLine": "BUOY: We found the cradle trail crossing outlaw zone. Stay outside it.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The mark held. Your bearing put the trail back together.",
    "b": "Bearing shared. BUOY kept the original search lead.",
    "c": "You left. The cradle trail kept crossing outlaw zone."
  }
});
