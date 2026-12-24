// ADDENDUM ON THE BORDER CHECKPOINT — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

const spec = livedSpec({
  "id": "lived_border_checkpoint_anomaly_verge_layers_admirers",
  "title": "ADDENDUM ON THE BORDER CHECKPOINT",
  "factionId": "faction_verge_layers",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": 0,
      "dz": 0,
      "scanLabel": "VERGE 1"
    },
    {
      "role": "hull_1",
      "archetype": "quiet_ghost",
      "factionId": "faction_verge_layers",
      "dx": -150,
      "dz": 90,
      "scanLabel": "VERGE 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Record the return",
      "playerLine": "I will record one return and keep the transmitter closed."
    },
    {
      "id": "b",
      "label": "Compare the traces",
      "playerLine": "Put the first addendum trace beside the newest return."
    },
    {
      "id": "c",
      "label": "Leave it unread",
      "playerLine": "I will not answer. Leave the addendum signal alone."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "orbit",
    "toll": false,
    "hail": "VERGE: The addendum signal repeats from border checkpoint. Do not answer its second voice.",
    "lines": [
      "The instrument needle returns to zero one beat too late.",
      "VERGE keeps the receiver muted between each pass.",
      "The addendum has a serial someone still loves.",
      "The border checkpoint hums at one level. Your throttle is not it."
    ],
    "work": "VERGE: We hold. Quiet engines, patient hands.",
    "spoken": {
      "a": "Return recorded. The second voice arrived on the old timestamp.",
      "b": "Traces aligned. VERGE found the same missing interval.",
      "c": "You left it unread. The signal stayed at border checkpoint."
    }
  }
});

export const encounterOrder = 464;
export const trigger = deepFreeze(livedTrigger(spec.id, "border_checkpoint"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "anomaly",
    "place": "border_checkpoint",
    "twist": "admirers",
    "actor": "faction_verge_layers"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "ADDENDUM ON THE BORDER CHECKPOINT",
  "primaryLine": "VERGE: The addendum signal repeats from border checkpoint. Do not answer its second voice.",
  "factionId": "faction_verge_layers",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "Return recorded. The second voice arrived on the old timestamp.",
    "b": "Traces aligned. VERGE found the same missing interval.",
    "c": "You left it unread. The signal stayed at border checkpoint."
  }
});
