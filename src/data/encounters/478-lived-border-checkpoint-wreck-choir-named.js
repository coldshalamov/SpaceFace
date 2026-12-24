// PIN ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_wreck_choir_named",
  "title": "PIN ON THE BORDER CHECKPOINT",
  "factionId": "faction_choir",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 0,
      "dz": 0,
      "scanLabel": "CANTOR 1"
    },
    {
      "role": "hull_1",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": -150,
      "dz": 90,
      "scanLabel": "CANTOR 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the plate",
      "playerLine": "I will read the pin plate before anyone starts the tow."
    },
    {
      "id": "b",
      "label": "Hold the wreck",
      "playerLine": "I can hold the wreck clear while you check the registry."
    },
    {
      "id": "c",
      "label": "Leave it drifting",
      "playerLine": "I am leaving it here. Keep the pin out of my route."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "CANTOR: The pin is stamped on a wreck at border checkpoint. Do not cut yet.",
    "lines": [
      "The hull number stops halfway through the last digit.",
      "CANTOR keeps the cutting torch pointed at the deck.",
      "The pin has a serial someone still loves.",
      "Nobody in border checkpoint looks up for engine noise."
    ],
    "work": "CANTOR: No hurry in this berth. Hold.",
    "spoken": {
      "a": "Plate read. The registry lists a shift, not a final owner.",
      "b": "Wreck held. The next registry pass can happen without drift.",
      "c": "You left it. The pin keeps its slow turn at border checkpoint."
    }
  }
});

export const encounterOrder = 478;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "border_checkpoint",
    "twist": "named",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PIN ON THE BORDER CHECKPOINT",
  "primaryLine": "CANTOR: The pin is stamped on a wreck at border checkpoint. Do not cut yet.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Plate read. The registry lists a shift, not a final owner.",
    "b": "Wreck held. The next registry pass can happen without drift.",
    "c": "You left it. The pin keeps its slow turn at border checkpoint."
  }
});
