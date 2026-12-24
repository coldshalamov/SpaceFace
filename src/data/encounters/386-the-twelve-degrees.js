// TWELVE DEGREES — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "twelve_degrees",
  "title": "TWELVE DEGREES",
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
      "label": "Share heat",
      "playerLine": "Sharing heat.",
      "requires": {
        "module": "mod_heat_lure_s"
      }
    },
    {
      "id": "b",
      "label": "Trade a can",
      "playerLine": "One can."
    },
    {
      "id": "c",
      "label": "Drink and leave",
      "playerLine": "Drinking. Leaving."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "hold",
    "toll": false,
    "hail": "NELL: They took the cans and the grade. Tea is hot. Air is not.",
    "lines": [
      "Colony ring at twelve. The canisters are already gone.",
      "Tea is not air. They know. They offer it anyway."
    ],
    "work": "NELL: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Someone sleeps warmer. The ring does not.",
      "b": "A can changed hands. Twelve degrees stays twelve.",
      "c": "You drank. The ring is still cold."
    }
  }
});

export const encounterOrder = 386;
export const trigger = deepFreeze(livedTrigger(spec.id, "colony"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "colony",
    "twist": "none",
    "actor": "faction_free"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "TWELVE DEGREES",
  "primaryLine": "NELL: They took the cans and the grade. Tea is hot. Air is not.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Someone sleeps warmer. The ring does not.",
    "b": "A can changed hands. Twelve degrees stays twelve.",
    "c": "You drank. The ring is still cold."
  }
});
