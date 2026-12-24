// WRONG BERTH — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "wrong_berth",
  "title": "WRONG BERTH",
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
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Correct the name",
      "playerLine": "Correcting the name."
    },
    {
      "id": "b",
      "label": "Accept their hull",
      "playerLine": "I'll wear their hull."
    },
    {
      "id": "c",
      "label": "Ignore the hail",
      "playerLine": "Not my hull."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "CLERK: You are not the hull on this hail. Ref 44-C. State the hull you are.",
    "lines": [
      "The hail wants a ship that docked yesterday.",
      "Accepting their hull is how manifests rot."
    ],
    "work": "CLERK: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Their missing ship stays missing. You stay you.",
      "b": "You wore a name that is not yours. Ref 44-C enjoyed it.",
      "c": "Ignored. The hail keeps looking for a hull you are not."
    }
  }
});

export const encounterOrder = 390;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "patrol_corridor",
    "twist": "none",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "WRONG BERTH",
  "primaryLine": "CLERK: You are not the hull on this hail. Ref 44-C. State the hull you are.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Their missing ship stays missing. You stay you.",
    "b": "You wore a name that is not yours. Ref 44-C enjoyed it.",
    "c": "Ignored. The hail keeps looking for a hull you are not."
  }
});
