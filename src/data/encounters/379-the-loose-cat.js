// LOOSE CAT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "loose_cat",
  "title": "LOOSE CAT",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "NELL 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "NELL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Sweep the spar",
      "playerLine": "Sweeping the spar."
    },
    {
      "id": "b",
      "label": "Post a bounty of fish",
      "playerLine": "Fish on the board."
    },
    {
      "id": "c",
      "label": "Call it drifted",
      "playerLine": "She drifted."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": false,
    "hail": "NELL: Answers to none of us. We are temporary. She is not.",
    "lines": [
      "Suit-orange, last seen on the greenhouse spar.",
      "Do not call a tender. She bites tethers."
    ],
    "work": "NELL: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Visor-flash in a spar. The cat was never temporary.",
      "b": "A fish bounty. The colony will argue about the price.",
      "c": "A new rumor. No visor."
    }
  }
});

export const encounterOrder = 379;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "colony",
    "twist": "none",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "LOOSE CAT",
  "primaryLine": "NELL: Answers to none of us. We are temporary. She is not.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Visor-flash in a spar. The cat was never temporary.",
    "b": "A fish bounty. The colony will argue about the price.",
    "c": "A new rumor. No visor."
  }
});
