// BOOT ON THE NEBULA FOG — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_nebula_fog_distress_vael_k1",
  "title": "BOOT ON THE NEBULA FOG",
  "factionId": "faction_vael",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VAEL 1"
    },
    {
      "role": "hull_1",
      "archetype": "customs_cutter",
      "factionId": "faction_vael",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VAEL 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Answer the call",
      "playerLine": "I have the boot call. Send its last clean bearing."
    },
    {
      "id": "b",
      "label": "Hold a lamp",
      "playerLine": "I can hold a lamp outside the caller’s approach."
    },
    {
      "id": "c",
      "label": "Leave the call",
      "playerLine": "I cannot answer. Keep my hull clear of nebula fog."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "VAEL: A distress call names the boot near nebula fog. Answer or stand clear.",
    "lines": [
      "The distress tone repeats on the same damaged second.",
      "VAEL leaves the rescue channel open after the call ends.",
      "The boot has a serial someone still loves.",
      "The nebula fog sounds the same at idle or at full burn."
    ],
    "work": "VAEL: Still holding. Nobody here is paid by the minute.",
    "spoken": {
      "a": "Call answered. The bearing stopped moving while you listened.",
      "b": "Lamp held. VAEL took the caller through the marked gap.",
      "c": "You left. The boot call stayed open on their board."
    }
  }
});

export const encounterOrder = 513;
export const trigger = deepFreeze(livedTrigger(spec.id, "nebula_fog"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "distress",
    "place": "nebula_fog",
    "twist": "k1",
    "actor": "faction_vael"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "BOOT ON THE NEBULA FOG",
  "primaryLine": "VAEL: A distress call names the boot near nebula fog. Answer or stand clear.",
  "factionId": "faction_vael",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Call answered. The bearing stopped moving while you listened.",
    "b": "Lamp held. VAEL took the caller through the marked gap.",
    "c": "You left. The boot call stayed open on their board."
  }
});
