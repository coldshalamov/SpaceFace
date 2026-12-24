// REHEARSED SCAN — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "rehearsed_scan",
  "title": "REHEARSED SCAN",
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
      "label": "Play the hull",
      "playerLine": "Playing along."
    },
    {
      "id": "b",
      "label": "Ask who grades drills",
      "playerLine": "Who grades this?"
    },
    {
      "id": "c",
      "label": "Refuse the scene",
      "playerLine": "Not your stage."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CLERK: Stand by. This verification is a drill. Ref 44-C still applies.",
    "lines": [
      "They already graded the boarding before you arrived.",
      "Theater with a real reference number."
    ],
    "work": "CLERK: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Drill signed. Your hold never opened.",
      "b": "The grader is a desk you will not meet. The drill still signed.",
      "c": "You refused. Ref 44-C noted a temperament."
    }
  }
});

export const encounterOrder = 384;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "patrol",
    "place": "border_checkpoint",
    "twist": "logic",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "REHEARSED SCAN",
  "primaryLine": "CLERK: Stand by. This verification is a drill. Ref 44-C still applies.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Drill signed. Your hold never opened.",
    "b": "The grader is a desk you will not meet. The drill still signed.",
    "c": "You refused. Ref 44-C noted a temperament."
  }
});
