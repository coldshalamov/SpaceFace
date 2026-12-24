// CRADLE ON THE REFINERY APPROACH — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Ceres Refinery card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';
import { stationLine } from '../communityPersonality.js';

const spec = livedSpec({
  "id": "lived_refinery_approach_wreck_dmc_depth",
  "title": "CRADLE ON THE REFINERY APPROACH",
  "factionId": "faction_dmc",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": 0,
      "dz": 0,
      "scanLabel": "FOREMAN 1"
    },
    {
      "role": "hull_1",
      "archetype": "mule_trader",
      "factionId": "faction_dmc",
      "dx": -150,
      "dz": 90,
      "scanLabel": "FOREMAN 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Read the plate",
      "playerLine": "I’ll read the cradle plate before anyone quotes a grade."
    },
    {
      "id": "b",
      "label": "Hold the wreck",
      "playerLine": "I’ll hold it steady while the registry grades the cut."
    },
    {
      "id": "c",
      "label": "Leave it drifting",
      "playerLine": "I’m leaving it. File the cradle as pre-owned, barely sank."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "toll": false,
    "hail": "FOREMAN: Wreck on the approach carries a cradle stamp. Registry grades before torches.",
    "lines": [
      "The hull number stops mid-digit, the way shift one stopped mid-shift.",
      "FOREMAN keeps the torch pointed at the deck. A cut here is a moral act.",
      "The cradle has two prior owners. Both are listed; neither complained.",
      stationLine('station_ceres', 1) || 'Pre-owned, barely sank, the registry says, with a straight face.'
    ],
    "work": "FOREMAN: Holding. Tragedy keeps hours; the scale keeps tonnage.",
    "spoken": {
      "a": "Plate read. The registry lists a grade, a shift, and no final owner.",
      "b": "Wreck held. The registry passed it twice; nothing drifted but its price.",
      "c": "You left it. The cradle keeps its slow turn, third owner pending."
    }
  }
});

export const encounterOrder = 465;
export const trigger = deepFreeze(livedTrigger(spec.id, "refinery_approach"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "refinery_approach",
    "twist": "depth",
    "actor": "faction_dmc"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "CRADLE ON THE REFINERY APPROACH",
  "primaryLine": "FOREMAN: Wreck on the approach carries a cradle stamp. Registry grades before torches.",
  "factionId": "faction_dmc",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Plate read. The registry lists a shift, not a final owner.",
    "b": "Wreck held. The next registry pass can happen without drift.",
    "c": "You left it. The cradle keeps its slow turn at refinery approach."
  }
});
