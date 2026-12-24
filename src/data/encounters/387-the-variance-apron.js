// VARIANCE ON THE APRON — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "variance_apron",
  "title": "VARIANCE ON THE APRON",
  "factionId": "faction_helix",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "patrol_lawman",
      "factionId": "faction_helix",
      "dx": 0,
      "dz": 0,
      "scanLabel": "HX-04 1"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Initial the file",
      "playerLine": "Initialed."
    },
    {
      "id": "b",
      "label": "Wait out the mug",
      "playerLine": "I'll wait the mug."
    },
    {
      "id": "c",
      "label": "Depart unsigned",
      "playerLine": "Departing unsigned."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "HX-04 — VARIANCE FILE OPEN. CREW IS DRINKING. BERTH IS NOT. NO ACTION REQUIRED.",
    "lines": [
      "Helix does not raise its voice. The file does not blink.",
      "No action required is not the same as nothing happened."
    ],
    "work": "HX-04: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "The fine and the tea share a hand. You initialed.",
      "b": "The mug ended. The file noticed you waiting.",
      "c": "Unsigned. The variance remains open, which is its hobby."
    }
  }
});

export const encounterOrder = 387;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "puzzle",
    "place": "border_checkpoint",
    "twist": "none",
    "actor": "faction_helix"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "VARIANCE ON THE APRON",
  "primaryLine": "HX-04 — VARIANCE FILE OPEN. CREW IS DRINKING. BERTH IS NOT. NO ACTION REQUIRED.",
  "factionId": "faction_helix",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The fine and the tea share a hand. You initialed.",
    "b": "The mug ended. The file noticed you waiting.",
    "c": "Unsigned. The variance remains open, which is its hobby."
  }
});
