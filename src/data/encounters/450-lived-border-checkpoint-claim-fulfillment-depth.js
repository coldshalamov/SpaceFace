// KETTLE ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_claim_fulfillment_depth",
  "title": "KETTLE ON THE BORDER CHECKPOINT",
  "factionId": "faction_fulfillment",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DISPATCH 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_fulfillment",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DISPATCH 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Mark the boundary",
      "playerLine": "I will mark the kettle face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the kettle inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "DISPATCH: The kettle sits inside our claim at border checkpoint. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "DISPATCH counts a boundary by the gaps between markers.",
      "The kettle has a serial someone still loves.",
      "The noise in border checkpoint was running before your drive."
    ],
    "work": "DISPATCH: Holding. The work decides when it is done.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. DISPATCH added one pin where the line bends.",
      "c": "You left. The kettle face remains under their claim."
    }
  }
});

export const encounterOrder = 450;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "border_checkpoint",
    "twist": "depth",
    "actor": "faction_fulfillment"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "KETTLE ON THE BORDER CHECKPOINT",
  "primaryLine": "DISPATCH: The kettle sits inside our claim at border checkpoint. Keep your cutter out.",
  "factionId": "faction_fulfillment",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. DISPATCH added one pin where the line bends.",
    "c": "You left. The kettle face remains under their claim."
  }
});
