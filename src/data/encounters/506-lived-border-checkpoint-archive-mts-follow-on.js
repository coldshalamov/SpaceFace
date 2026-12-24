// DENT ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Customs Gate card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_archive_mts_follow_on",
  "title": "DENT ON THE BORDER CHECKPOINT",
  "factionId": "faction_mts",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": 0,
      "dz": 0,
      "scanLabel": "DESK 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_mts",
      "dx": -150,
      "dz": 90,
      "scanLabel": "DESK 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the name",
      "playerLine": "I’ll read the dent plate exactly as it is cut."
    },
    {
      "id": "b",
      "label": "Copy the record",
      "playerLine": "Copy the shift mark too; the gate keeps the original."
    },
    {
      "id": "c",
      "label": "Leave the plate",
      "playerLine": "I won’t alter it. The dent transits unread."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "DESK: The dent carries a name at the checkpoint. Read it; we read everything twice.",
    "lines": [
      "The gate ledger keeps a space where a crew count should be, in triplicate.",
      "DESK reads the date before the name, then reads both again.",
      "The dent was weighed at entry. Nobody logged the exit count.",
      "The green lamp has meant go for eleven months, and the queue believes it."
    ],
    "work": "DESK: Holding. The count finishes when the lamp authorizes a number.",
    "spoken": {
      "a": "Name read once. The ledger wanted a second reading; you were gone.",
      "b": "Record copied. DESK left the blank field blank, in triplicate.",
      "c": "You left the plate. Its lettering stays on the gate’s unread shelf."
    }
  }
});

export const encounterOrder = 506;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "archive",
    "place": "border_checkpoint",
    "twist": "follow_on",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "DENT ON THE BORDER CHECKPOINT",
  "primaryLine": "DESK: The dent carries a name at the checkpoint. Read it; we read everything twice.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Name read once. The plate gives no second line.",
    "b": "Record copied. DESK left the blank field blank.",
    "c": "You left the plate. Its lettering stayed at border checkpoint."
  }
});
