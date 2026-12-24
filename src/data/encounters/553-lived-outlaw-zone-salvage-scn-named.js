// VISOR ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_salvage_scn_named",
  "title": "VISOR ON THE OUTLAW ZONE",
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
      "label": "Secure the piece",
      "playerLine": "I will secure the visor before it hits the lane."
    },
    {
      "id": "b",
      "label": "Mark the owner",
      "playerLine": "Put the last owner on record before anyone cuts metal."
    },
    {
      "id": "c",
      "label": "Leave the wreck",
      "playerLine": "I will not claim it. Leave the visor at outlaw zone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "CLERK: The visor came loose at outlaw zone. We have not called it scrap.",
    "lines": [
      "Their salvage clamp has one tooth bent toward the wreck.",
      "CLERK tags loose mass before anyone brings a torch.",
      "The visor has a serial someone still loves.",
      "The outlaw zone hums at one level. Your throttle is not it."
    ],
    "work": "CLERK: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Piece secured. The cut starts after the ownership mark.",
      "b": "Owner marked. CLERK kept the saws cold for one shift.",
      "c": "You left it. The visor remains loose at outlaw zone."
    }
  }
});

export const encounterOrder = 553;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "outlaw_zone",
    "twist": "named",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VISOR ON THE OUTLAW ZONE",
  "primaryLine": "CLERK: The visor came loose at outlaw zone. We have not called it scrap.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Piece secured. The cut starts after the ownership mark.",
    "b": "Owner marked. CLERK kept the saws cold for one shift.",
    "c": "You left it. The visor remains loose at outlaw zone."
  }
});
