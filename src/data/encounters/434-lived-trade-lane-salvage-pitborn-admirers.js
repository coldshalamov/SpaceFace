// ADDENDUM ON THE TRADE LANE — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_trade_lane_salvage_pitborn_admirers",
  "title": "ADDENDUM ON THE TRADE LANE",
  "factionId": "faction_pitborn",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": 0,
      "dz": 0,
      "scanLabel": "PIT 1"
    },
    {
      "role": "hull_1",
      "archetype": "bruiser_brawler",
      "factionId": "faction_pitborn",
      "dx": -150,
      "dz": 90,
      "scanLabel": "PIT 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Secure the piece",
      "playerLine": "I will secure the addendum before it hits the lane."
    },
    {
      "id": "b",
      "label": "Mark the owner",
      "playerLine": "Put the last owner on record before anyone cuts metal."
    },
    {
      "id": "c",
      "label": "Leave the wreck",
      "playerLine": "I will not claim it. Leave the addendum at trade lane."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "depart",
    "toll": false,
    "hail": "PIT: The addendum came loose at trade lane. We have not called it scrap.",
    "lines": [
      "Their salvage clamp has one tooth bent toward the wreck.",
      "PIT tags loose mass before anyone brings a torch.",
      "The addendum has a serial someone still loves.",
      "The trade lane hums at one level. Your throttle is not it."
    ],
    "work": "PIT: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Piece secured. The cut starts after the ownership mark.",
      "b": "Owner marked. PIT kept the saws cold for one shift.",
      "c": "You left it. The addendum remains loose at trade lane."
    }
  }
});

export const encounterOrder = 434;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "trade_lane",
    "twist": "admirers",
    "actor": "faction_pitborn"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ADDENDUM ON THE TRADE LANE",
  "primaryLine": "PIT: The addendum came loose at trade lane. We have not called it scrap.",
  "factionId": "faction_pitborn",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Piece secured. The cut starts after the ownership mark.",
    "b": "Owner marked. PIT kept the saws cold for one shift.",
    "c": "You left it. The addendum remains loose at trade lane."
  }
});
