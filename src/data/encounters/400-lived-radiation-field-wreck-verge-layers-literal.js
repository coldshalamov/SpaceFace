// PLAQUE ON THE RADIATION FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_radiation_field_wreck_verge_layers_literalized",
  "title": "PLAQUE ON THE RADIATION FIELD",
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
      "label": "Read the plate",
      "playerLine": "I will read the plaque plate before anyone starts the tow."
    },
    {
      "id": "b",
      "label": "Hold the wreck",
      "playerLine": "I can hold the wreck clear while you check the registry."
    },
    {
      "id": "c",
      "label": "Leave it drifting",
      "playerLine": "I am leaving it here. Keep the plaque out of my route."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "VERGE: The plaque is stamped on a wreck at radiation field. Do not cut yet.",
    "lines": [
      "The hull number stops halfway through the last digit.",
      "VERGE keeps the cutting torch pointed at the deck.",
      "The plaque has a serial someone still loves.",
      "The radiation field hums at one level. Your throttle is not it."
    ],
    "work": "VERGE: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Plate read. The registry lists a shift, not a final owner.",
      "b": "Wreck held. The next registry pass can happen without drift.",
      "c": "You left it. The plaque keeps its slow turn at radiation field."
    }
  }
});

export const encounterOrder = 400;
export const trigger = deepFreeze(livedTrigger(spec.id, "radiation_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "radiation_field",
    "twist": "literalized",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PLAQUE ON THE RADIATION FIELD",
  "primaryLine": "VERGE: The plaque is stamped on a wreck at radiation field. Do not cut yet.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Plate read. The registry lists a shift, not a final owner.",
    "b": "Wreck held. The next registry pass can happen without drift.",
    "c": "You left it. The plaque keeps its slow turn at radiation field."
  }
});
