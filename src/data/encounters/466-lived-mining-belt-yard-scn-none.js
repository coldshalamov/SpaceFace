// LAMP ON THE MINING BELT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_mining_belt_yard_scn_none",
  "title": "LAMP ON THE MINING BELT",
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
      "label": "Take the tool",
      "playerLine": "I will take the lamp tool and finish the loose bracket."
    },
    {
      "id": "b",
      "label": "Call relief",
      "playerLine": "Send the next shift before the yard light goes dark."
    },
    {
      "id": "c",
      "label": "Leave the shift",
      "playerLine": "I cannot stay. Leave the lamp for the next crew."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "LAMP",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "CLERK: The lamp needs a hand at mining belt. The shift is already short.",
    "lines": [
      "The work light marks one empty station on the bench.",
      "CLERK records the tool before recording the delay.",
      "The lamp has a serial someone still loves.",
      "Full burn changes the distance, not how mining belt sounds."
    ],
    "interstitial": "The bench ledger lists a hand that has not clocked in for two seasons.",
    "work": "CLERK: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Bracket seated. The work light held through the last turn.",
      "b": "Relief called. CLERK kept the tool on the bench.",
      "c": "You left. The unfinished lamp stayed inside the yard line."
    }
  }
});

export const encounterOrder = 466;
export const trigger = deepFreeze(livedTrigger(spec.id, "mining_belt"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "yard",
    "place": "mining_belt",
    "twist": "none",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "LAMP ON THE MINING BELT",
  "primaryLine": "CLERK: The lamp needs a hand at mining belt. The shift is already short.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Bracket seated. The work light held through the last turn.",
    "b": "Relief called. CLERK kept the tool on the bench.",
    "c": "You left. The unfinished lamp stayed inside the yard line."
  }
});
