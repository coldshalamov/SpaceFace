// ASH ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_convoy_choir_admirers",
  "title": "ASH ON THE PATROL CORRIDOR",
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
      "label": "Take rear watch",
      "playerLine": "I will take the rear and count every convoy lamp."
    },
    {
      "id": "b",
      "label": "Open a lane",
      "playerLine": "I can clear the patrol corridor crossing for the last hull."
    },
    {
      "id": "c",
      "label": "Let them pass",
      "playerLine": "I am not joining. Keep the ash inside your formation."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CANTOR: The ash rides with this convoy through patrol corridor. Hold formation.",
    "lines": [
      "The convoy keeps one empty slot for a hull that never came.",
      "CANTOR calls each lamp by position, not by name.",
      "The ash has a serial someone still loves.",
      "The patrol corridor sounds the same at idle or at full burn."
    ],
    "work": "CANTOR: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Rear watch held. Every lamp came through in the same order.",
      "b": "Lane opened. The last hull passed without spending its reserve.",
      "c": "You let them pass. The ash stayed in convoy."
    }
  }
});

export const encounterOrder = 449;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "convoy",
    "place": "patrol_corridor",
    "twist": "admirers",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ASH ON THE PATROL CORRIDOR",
  "primaryLine": "CANTOR: The ash rides with this convoy through patrol corridor. Hold formation.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Rear watch held. Every lamp came through in the same order.",
    "b": "Lane opened. The last hull passed without spending its reserve.",
    "c": "You let them pass. The ash stayed in convoy."
  }
});
