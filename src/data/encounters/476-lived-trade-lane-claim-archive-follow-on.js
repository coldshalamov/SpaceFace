// DENT ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_claim_archive_follow_on",
  "title": "DENT ON THE TRADE LANE",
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
      "label": "Mark the boundary",
      "playerLine": "I will mark the dent face and leave your cutters room."
    },
    {
      "id": "b",
      "label": "Check the survey",
      "playerLine": "Show me the survey pin before you call this ground yours."
    },
    {
      "id": "c",
      "label": "Leave the claim",
      "playerLine": "I will not work it. Keep the dent inside your line."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "ARCHIVIST: The dent sits inside our claim at trade lane. Keep your cutter out.",
    "lines": [
      "The claim pins lean away from the deepest cut.",
      "ARCHIVIST counts a boundary by the gaps between markers.",
      "The dent has a serial someone still loves.",
      "Full burn changes the distance, not how trade lane sounds."
    ],
    "work": "ARCHIVIST: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Boundary marked. Both cutter tracks stayed on their own side.",
      "b": "Survey checked. ARCHIVIST added one pin where the line bends.",
      "c": "You left. The dent face remains under their claim."
    }
  }
});

export const encounterOrder = 476;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "claim",
    "place": "trade_lane",
    "twist": "follow_on",
    "actor": "faction_archive"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "DENT ON THE TRADE LANE",
  "primaryLine": "ARCHIVIST: The dent sits inside our claim at trade lane. Keep your cutter out.",
  "factionId": "faction_archive",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Boundary marked. Both cutter tracks stayed on their own side.",
    "b": "Survey checked. ARCHIVIST added one pin where the line bends.",
    "c": "You left. The dent face remains under their claim."
  }
});
