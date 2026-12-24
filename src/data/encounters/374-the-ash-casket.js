// ASH CASKET — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "ash_casket",
  "title": "ASH CASKET",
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
    },
    {
      "role": "hull_2",
      "archetype": "choir_zealot",
      "factionId": "faction_choir",
      "dx": 160,
      "dz": 70,
      "scanLabel": "CANTOR 3"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Take the outside station",
      "playerLine": "I'll take the outside station."
    },
    {
      "id": "b",
      "label": "Match and stay",
      "playerLine": "Matching burn."
    },
    {
      "id": "c",
      "label": "Pass wide",
      "playerLine": "Passing wide."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "creep",
    "toll": false,
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "ASH CASKET",
      "dx": 54,
      "dz": -28,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "CANTOR: No drive. Match burn. Do not pass inside the ash.",
    "lines": [
      "The casket has no transponder, only a name tape.",
      "Half burn is the whole courtesy."
    ],
    "work": "CANTOR: Holding. The lane keeps its own clock.",
    "spoken": {
      "a": "Ash arrives whole. You were the outside station.",
      "b": "You matched. The lane did not inhale it.",
      "c": "You passed wide. The casket kept its pace."
    }
  }
});

export const encounterOrder = 374;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "civilian_core",
    "twist": "none",
    "actor": "faction_choir"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ASH CASKET",
  "primaryLine": "CANTOR: No drive. Match burn. Do not pass inside the ash.",
  "factionId": "faction_choir",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Ash arrives whole. You were the outside station.",
    "b": "You matched. The lane did not inhale it.",
    "c": "You passed wide. The casket kept its pace."
  }
});
