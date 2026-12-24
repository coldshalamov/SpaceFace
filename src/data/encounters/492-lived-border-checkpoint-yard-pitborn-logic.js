// FILTER ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_yard_pitborn_logic",
  "title": "FILTER ON THE BORDER CHECKPOINT",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the tool",
      "playerLine": "I will take the filter tool and finish the loose bracket."
    },
    {
      "id": "b",
      "label": "Call relief",
      "playerLine": "Send the next shift before the yard light goes dark."
    },
    {
      "id": "c",
      "label": "Leave the shift",
      "playerLine": "I cannot stay. Leave the filter for the next crew."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "PIT: The filter needs a hand at border checkpoint. The shift is already short.",
    "lines": [
      "The work light marks one empty station on the bench.",
      "PIT records the tool before recording the delay.",
      "The filter has a serial someone still loves.",
      "The border checkpoint sounds the same at idle or at full burn."
    ],
    "work": "PIT: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Bracket seated. The work light held through the last turn.",
      "b": "Relief called. PIT kept the tool on the bench.",
      "c": "You left. The unfinished filter stayed inside the yard line."
    }
  }
});

export const encounterOrder = 492;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "border_checkpoint",
    "twist": "logic",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "FILTER ON THE BORDER CHECKPOINT",
  "primaryLine": "PIT: The filter needs a hand at border checkpoint. The shift is already short.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Bracket seated. The work light held through the last turn.",
    "b": "Relief called. PIT kept the tool on the bench.",
    "c": "You left. The unfinished filter stayed inside the yard line."
  }
});
