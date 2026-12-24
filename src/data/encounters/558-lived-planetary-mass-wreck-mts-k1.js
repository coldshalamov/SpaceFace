// TAG ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_wreck_mts_k1",
  "title": "TAG ON THE PLANETARY MASS",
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
      "label": "Read the plate",
      "playerLine": "I will read the tag plate before anyone starts the tow."
    },
    {
      "id": "b",
      "label": "Hold the wreck",
      "playerLine": "I can hold the wreck clear while you check the registry."
    },
    {
      "id": "c",
      "label": "Leave it drifting",
      "playerLine": "I am leaving it here. Keep the tag out of my route."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "DESK: The tag is stamped on a wreck at planetary mass. Do not cut yet.",
    "lines": [
      "The hull number stops halfway through the last digit.",
      "DESK keeps the cutting torch pointed at the deck.",
      "The tag has a serial someone still loves.",
      "The planetary mass sounds the same at idle or at full burn."
    ],
    "work": "DESK: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Plate read. The registry lists a shift, not a final owner.",
      "b": "Wreck held. The next registry pass can happen without drift.",
      "c": "You left it. The tag keeps its slow turn at planetary mass."
    }
  }
});

export const encounterOrder = 558;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "planetary_mass",
    "twist": "k1",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "TAG ON THE PLANETARY MASS",
  "primaryLine": "DESK: The tag is stamped on a wreck at planetary mass. Do not cut yet.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Plate read. The registry lists a shift, not a final owner.",
    "b": "Wreck held. The next registry pass can happen without drift.",
    "c": "You left it. The tag keeps its slow turn at planetary mass."
  }
});
