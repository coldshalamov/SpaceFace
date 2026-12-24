// SLOT ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
// DUST P1d voice pass: Tethys Trade Hub card (src/data/communityPersonality.js). Text only.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';
import { stationLine } from '../communityPersonality.js';

const spec = livedSpec({
  "id": "lived_trade_lane_wreck_mule_trader_literalized",
  "title": "SLOT ON THE TRADE LANE",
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
      "label": "Read the plate",
      "playerLine": "I’ll read the slot plate before anyone quotes the wreck."
    },
    {
      "id": "b",
      "label": "Hold the wreck",
      "playerLine": "I’ll hold it clear while the desk checks its standing."
    },
    {
      "id": "c",
      "label": "Leave it drifting",
      "playerLine": "Not my lien. Let the slot keep its account."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "MOSS: That wreck’s slot stamp is exchange property. The board is live; no cutting.",
    "lines": [
      "The hull number stops mid-digit, like a quote interrupted mid-war.",
      "MOSS keeps the torch pointed at the deck until the desk certifies the shadow.",
      "The slot has a standing account. Dead hulls keep worse credit than live ones.",
      stationLine('station_tethys', 3) || 'The board quotes the wreck daily; the wreck never replies.'
    ],
    "work": "MOSS: Holding. The delay splits; my patience is the smaller half.",
    "spoken": {
      "a": "Plate read. The exchange lists a shift, a lien, and no final owner.",
      "b": "Wreck held. DESK logged the hold as a delay, split two ways.",
      "c": "You left it. The slot keeps its slow turn, accruing."
    }
  }
});

export const encounterOrder = 504;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "trade_lane",
    "twist": "literalized",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "SLOT ON THE TRADE LANE",
  "primaryLine": "MOSS: That wreck’s slot stamp is exchange property. The board is live; no cutting.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Plate read. The registry lists a shift, not a final owner.",
    "b": "Wreck held. The next registry pass can happen without drift.",
    "c": "You left it. The slot keeps its slow turn at trade lane."
  }
});
