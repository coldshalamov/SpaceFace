// PUCK ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_salvage_mule_trader_literalized",
  "title": "PUCK ON THE NEBULA FOG",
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
      "label": "Secure the piece",
      "playerLine": "I will secure the puck before it hits the lane."
    },
    {
      "id": "b",
      "label": "Mark the owner",
      "playerLine": "Put the last owner on record before anyone cuts metal."
    },
    {
      "id": "c",
      "label": "Leave the wreck",
      "playerLine": "I will not claim it. Leave the puck at nebula fog."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "MOSS: The puck came loose at nebula fog. We have not called it scrap.",
    "lines": [
      "Their salvage clamp has one tooth bent toward the wreck.",
      "MOSS tags loose mass before anyone brings a torch.",
      "The puck has a serial someone still loves.",
      "Full burn changes the distance, not how nebula fog sounds."
    ],
    "work": "MOSS: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "Piece secured. The cut starts after the ownership mark.",
      "b": "Owner marked. MOSS kept the saws cold for one shift.",
      "c": "You left it. The puck remains loose at nebula fog."
    }
  }
});

export const encounterOrder = 527;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "salvage",
    "place": "nebula_fog",
    "twist": "literalized",
    "actor": "mule_trader"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PUCK ON THE NEBULA FOG",
  "primaryLine": "MOSS: The puck came loose at nebula fog. We have not called it scrap.",
  "factionId": "faction_free",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Piece secured. The cut starts after the ownership mark.",
    "b": "Owner marked. MOSS kept the saws cold for one shift.",
    "c": "You left it. The puck remains loose at nebula fog."
  }
});
