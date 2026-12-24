// PUCK ON THE OUTLAW ZONE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_outlaw_zone_toll_understory_literalized",
  "title": "PUCK ON THE OUTLAW ZONE",
  "factionId": "faction_understory",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SABLE 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_understory",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SABLE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "SABLE, I will pay for the puck and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the puck count before I enter outlaw zone."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the puck; clear my hull from outlaw zone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "weave",
    "toll": true,
    "hail": "SABLE: The puck is due at outlaw zone. Pay, dispute, or keep moving.",
    "lines": [
      "The toll board has one number and three kinds of handwriting.",
      "SABLE counts the queue by hull, not by promise.",
      "The puck has a serial someone still loves.",
      "Full burn changes the distance, not how outlaw zone sounds."
    ],
    "work": "SABLE: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Count cleared. The puck crossed outlaw zone under your name.",
      "b": "Dispute logged. SABLE kept the original count intact.",
      "c": "Declined. The puck stays on their side of outlaw zone."
    }
  }
});

export const encounterOrder = 497;
export const trigger = deepFreeze(livedTrigger(spec.id, "outlaw_zone"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "outlaw_zone",
    "twist": "literalized",
    "actor": "faction_understory"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PUCK ON THE OUTLAW ZONE",
  "primaryLine": "SABLE: The puck is due at outlaw zone. Pay, dispute, or keep moving.",
  "factionId": "faction_understory",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The puck crossed outlaw zone under your name.",
    "b": "Dispute logged. SABLE kept the original count intact.",
    "c": "Declined. The puck stays on their side of outlaw zone."
  }
});
