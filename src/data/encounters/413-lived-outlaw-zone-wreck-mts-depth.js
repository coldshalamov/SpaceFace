// SHADE ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_outlaw_zone_wreck_mts_depth",
  "title": "SHADE ON THE OUTLAW ZONE",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Haul the shade clear of both hulls",
      "playerLine": "I drag the shade a hundred-eighty off both scavenger hulls and leave it settled."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, DESK — send the relief to Outlaw Zone; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, DESK — my hull is leaving Outlaw Zone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "SHADE",
      "dx": 40,
      "dz": -20,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "DESK: The shade is stamped on a wreck at Outlaw Zone. Do not cut yet. — SHADE ON THE OUTLAW ZONE.",
    "silentBeats": 4,
    "work": "DESK: The shade sits inside the scavengers' ring. Drag it a hundred-eighty clear of both their hulls — a hundred-twenty of line work at least — release, settle under five for a two-count. — SHADE ON THE OUTLAW ZONE.",
    "physical": {
      "isToll": false,
      "grantA": 54,
      "chargeB": 24,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "latched"
        },
        {
          "kind": "displaced",
          "dist": 120
        },
        {
          "kind": "clearOfActors",
          "of": [
            "hull_0",
            "hull_1"
          ],
          "dist": 180
        },
        {
          "kind": "released"
        },
        {
          "kind": "settled",
          "maxSpeed": 5,
          "holdS": 2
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
        "a": "DESK: Time ran out on the work ask — SHADE ON THE OUTLAW ZONE. Nothing owed either way — the lane forgets it.",
        "b": "DESK: The 24 cr stays spent — the relief still runs on your credit at Outlaw Zone; the close-in just never came — SHADE ON THE OUTLAW ZONE.",
        "c": "DESK: Time ran out on the work ask — SHADE ON THE OUTLAW ZONE. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 413;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "outlaw_zone",
    "twist": "depth",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SHADE ON THE OUTLAW ZONE",
  "primaryLine": "DESK: The shade is stamped on a wreck at Outlaw Zone. Do not cut yet.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The shade rests a hundred-eighty clear of both scavenger hulls at Outlaw Zone. — SHADE ON THE OUTLAW ZONE.",
    "b": "24 cr funded the relief call — DESK sends the shift at Outlaw Zone on your credit. — SHADE ON THE OUTLAW ZONE.",
    "c": "You left Outlaw Zone. The work stayed with the crew that owned it. — SHADE ON THE OUTLAW ZONE."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "clear_scav",
    "hasProp": true
  }
});
