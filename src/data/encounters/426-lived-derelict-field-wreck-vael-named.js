// HYMN ON THE DERELICT FIELD — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_derelict_field_wreck_vael_named",
  "title": "HYMN ON THE DERELICT FIELD",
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
      "label": "Deliver the hymn to the second hull",
      "playerLine": "The hymn berths at the second hull — I tow it there and park it inside thirty."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 24 cr, then close in slow",
      "playerLine": "Take 24 cr, VAEL — send the relief to Derelict Field; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, VAEL — my hull is leaving Derelict Field."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "ring",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "HYMN",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "VAEL: The hymn is stamped on a wreck at Derelict Field. Do not cut yet. — HYMN ON THE DERELICT FIELD.",
    "silentBeats": 4,
    "work": "VAEL: The hymn goes to the second hull, not ours — a hundred-twenty of haul. Tow it there, release, park it inside thirty, under three for a three-count. — HYMN ON THE DERELICT FIELD.",
    "physical": {
      "isToll": false,
      "grantA": 54,
      "chargeB": 24,
      "keepMotion": false,
      "aSteps": [
        {
          "kind": "latched"
        },
        {
          "kind": "displaced",
          "dist": 120
        },
        {
          "kind": "released"
        },
        {
          "kind": "parked",
          "at": "hull_1",
          "dist": 30,
          "maxSpeed": 3,
          "holdS": 3
        }
      ],
      "bSteps": [
        {
          "kind": "meet",
          "of": "hull_0",
          "dist": 60,
          "maxSpeed": 5,
          "holdS": 2
        }
      ],
      "timeout": {
        "a": "VAEL: Time ran out on the work ask — HYMN ON THE DERELICT FIELD. Nothing owed either way — the lane forgets it.",
        "b": "VAEL: The 24 cr stays spent — the relief still runs on your credit at Derelict Field; the close-in just never came — HYMN ON THE DERELICT FIELD.",
        "c": "VAEL: Time ran out on the work ask — HYMN ON THE DERELICT FIELD. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 426;
export const trigger = deepFreeze(livedTrigger(spec.id, "derelict_field"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wreck",
    "place": "derelict_field",
    "twist": "named",
    "actor": "faction_vael"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "HYMN ON THE DERELICT FIELD",
  "primaryLine": "VAEL: The hymn is stamped on a wreck at Derelict Field. Do not cut yet.",
  "factionId": "faction_vael",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The hymn is parked inside thirty of the second hull at Derelict Field — the first kept its hands off. — HYMN ON THE DERELICT FIELD.",
    "b": "24 cr funded the relief call — VAEL sends the shift at Derelict Field on your credit. — HYMN ON THE DERELICT FIELD.",
    "c": "You left Derelict Field. The work stayed with the crew that owned it. — HYMN ON THE DERELICT FIELD."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "deliver_second",
    "hasProp": true
  }
});
