// SPAR ON THE PATROL CORRIDOR — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_patrol_corridor_yard_archive_k1",
  "title": "SPAR ON THE PATROL CORRIDOR",
  "factionId": "faction_archive",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": 0,
      "dz": 0,
      "scanLabel": "ARCHIVIST 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_archive",
      "dx": -150,
      "dz": 90,
      "scanLabel": "ARCHIVIST 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the tool",
      "playerLine": "I will take the spar tool and finish the loose bracket."
    },
    {
      "id": "b",
      "label": "Call relief",
      "playerLine": "Send the next shift before the yard light goes dark."
    },
    {
      "id": "c",
      "label": "Leave the shift",
      "playerLine": "I cannot stay. Leave the spar for the next crew."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "ARCHIVIST: The spar needs a hand at patrol corridor. The shift is already short.",
    "lines": [
      "The work light marks one empty station on the bench.",
      "ARCHIVIST records the tool before recording the delay.",
      "The spar has a serial someone still loves.",
      "The patrol corridor hums at one level. Your throttle is not it."
    ],
    "work": "ARCHIVIST: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Bracket seated. The work light held through the last turn.",
      "b": "Relief called. ARCHIVIST kept the tool on the bench.",
      "c": "You left. The unfinished spar stayed inside the yard line."
    }
  }
});

export const encounterOrder = 505;
export const trigger = deepFreeze(livedTrigger(spec.id, "patrol_corridor"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "patrol_corridor",
    "twist": "k1",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SPAR ON THE PATROL CORRIDOR",
  "primaryLine": "ARCHIVIST: The spar needs a hand at patrol corridor. The shift is already short.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Bracket seated. The work light held through the last turn.",
    "b": "Relief called. ARCHIVIST kept the tool on the bench.",
    "c": "You left. The unfinished spar stayed inside the yard line."
  }
});
