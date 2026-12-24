// MANIFEST ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Customs Gate card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';
import { stationLine } from '../communityPersonality.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_toll_mule_trader_depth",
  "title": "MANIFEST ON THE BORDER CHECKPOINT",
  "factionId": "faction_free",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": 0,
      "dz": 0,
      "scanLabel": "MOSS 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_free",
      "dx": -150,
      "dz": 90,
      "scanLabel": "MOSS 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Pay the count",
      "playerLine": "MOSS, I’ll pay the toll and take the marked lane."
    },
    {
      "id": "b",
      "label": "Ask for proof",
      "playerLine": "Show me the fee schedule before I cross. All of it."
    },
    {
      "id": "c",
      "label": "Leave the toll",
      "playerLine": "I decline the toll. Keep my hull off the ledger."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": true,
    "hail": "MOSS: Toll at the checkpoint. One credit to pass. Processing the one is forty.",
    "lines": [
      "The toll board has one number, three handwritings, and no typos, ever.",
      "MOSS counts the queue by hull, not by promise. The lamp approves neither.",
      "The manifest has been processed four times. Its fee has four children.",
      stationLine('station_customs', 0) || 'Every fee here is small. The total has opinions.'
    ],
    "work": "MOSS: We hold. Quiet engines, patient hands, exact change.",
    "spoken": {
      "a": "Count cleared. The manifest crossed border checkpoint under your name.",
      "b": "Dispute logged. MOSS kept the original count intact.",
      "c": "Declined. The manifest stays on their side of border checkpoint."
    }
  }
});

export const encounterOrder = 562;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "toll",
    "place": "border_checkpoint",
    "twist": "depth",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "MANIFEST ON THE BORDER CHECKPOINT",
  "primaryLine": "MOSS: The manifest is due at border checkpoint. Pay, dispute, or keep moving.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Count cleared. The manifest crossed border checkpoint under your name.",
    "b": "Dispute logged. MOSS kept the original count intact.",
    "c": "Declined. The manifest stays on their side of border checkpoint."
  }
});
