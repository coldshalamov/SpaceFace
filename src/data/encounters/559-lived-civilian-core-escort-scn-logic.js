// CAN ON THE CIVILIAN CORE — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Helios Station card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';
import { sectorLine } from '../communityPersonality.js';

const spec = livedSpec({
  "id": "lived_civilian_core_escort_scn_logic",
  "title": "CAN ON THE CIVILIAN CORE",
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
      "label": "Take the lead",
      "playerLine": "I’ll take the lead. The can rides my wake, manifest first."
    },
    {
      "id": "b",
      "label": "Cover the flank",
      "playerLine": "I’ll hold the outside. Nothing unfiled crosses with us."
    },
    {
      "id": "c",
      "label": "Leave the escort",
      "playerLine": "Not my run. File the can as self-propelled."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "CLERK: Concord Core escort. Keep the can behind your drive. Bay 7 is expecting it.",
    "lines": [
      "The can’s manifest is older than the can. The hub honors both.",
      "CLERK checks the trailing lamp, then the paperwork, then the lamp again.",
      "The can was lost twice and found twice. Bay 7 kept both tickets.",
      sectorLine('sector_helios_prime', 0) || 'The hub keeps what the war left behind, alphabetically.'
    ],
    "work": "CLERK: Holding position. The can is not late; the war was.",
    "spoken": {
      "a": "Lead taken. The can crossed in convoy order, paperwork intact.",
      "b": "Flank held. Nothing followed the crossing that wasn’t filed first.",
      "c": "You left. CLERK logged the can as self-propelled. Bay 7 disagreed."
    }
  }
});

export const encounterOrder = 559;
export const trigger = deepFreeze(livedTrigger(spec.id, "civilian_core"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "escort",
    "place": "civilian_core",
    "twist": "logic",
    "actor": "faction_scn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CAN ON THE CIVILIAN CORE",
  "primaryLine": "CLERK: Concord Core escort. Keep the can behind your drive. Bay 7 is expecting it.",
  "factionId": "faction_scn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Lead taken. The escorted hull kept its lamps behind yours.",
    "b": "Flank clear. No second signal followed the crossing.",
    "c": "You left. CLERK kept the can on the marked course."
  }
});
