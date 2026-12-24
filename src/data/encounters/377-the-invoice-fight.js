// INVOICE FIGHT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "invoice_fight",
  "title": "INVOICE FIGHT",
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
      "label": "Certify the shadow",
      "playerLine": "The shadow is his."
    },
    {
      "id": "b",
      "label": "Split the delay",
      "playerLine": "Split the minute."
    },
    {
      "id": "c",
      "label": "Leave them on the clock",
      "playerLine": "Not my invoice."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "toll": false,
    "hail": "DESK: Your account is standing. His is not. He is in your shadow. Nothing personal.",
    "lines": [
      "Nothing personal is how MTS starts a fight.",
      "The shadow is a real occlusion, not a metaphor."
    ],
    "work": "DESK: Holding. The count finishes when it finishes.",
    "spoken": {
      "a": "One account eats the minute. The shadow was certified.",
      "b": "The delay split. Both desks hate you politely.",
      "c": "You left. The clock kept both of them."
    }
  }
});

export const encounterOrder = 377;
export const trigger = deepFreeze(livedTrigger(spec.id, "trade_lane"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "trade",
    "place": "trade_lane",
    "twist": "none",
    "actor": "faction_mts"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "INVOICE FIGHT",
  "primaryLine": "DESK: Your account is standing. His is not. He is in your shadow. Nothing personal.",
  "factionId": "faction_mts",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "One account eats the minute. The shadow was certified.",
    "b": "The delay split. Both desks hate you politely.",
    "c": "You left. The clock kept both of them."
  }
});
