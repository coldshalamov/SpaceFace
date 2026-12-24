// FILTER ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_planetary_mass_toll_none_follow_on",
  "title": "FILTER ON THE PLANETARY MASS",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "BUOY 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "BUOY 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "BUOY, I will pay for the filter and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the filter count before I enter planetary mass."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the filter; clear my hull from planetary mass."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": true,
    "hail": "BUOY: The filter is due at planetary mass. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "BUOY counts the queue by hull, not by promise.",
      "The filter has a serial someone still loves.",
      "The planetary mass sounds the same at idle or at full burn."
    ],
    "work": "BUOY: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Count cleared. The filter crossed planetary mass under your name.",
      "b": "Dispute logged. BUOY kept the original count intact.",
      "c": "Declined. The filter stays on their side of planetary mass."
    }
  }
});

export const encounterOrder = 432;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "planetary_mass",
    "twist": "follow_on",
    "actor": "none"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "FILTER ON THE PLANETARY MASS",
  "primaryLine": "BUOY: The filter is due at planetary mass. Pay, dispute, or keep moving.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The filter crossed planetary mass under your name.",
    "b": "Dispute logged. BUOY kept the original count intact.",
    "c": "Declined. The filter stays on their side of planetary mass."
  }
});
