// PIN ON THE PLANETARY MASS — lived vignette. External-only: the day planner must not roll this.
import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';
import { livedSpec, livedTrigger } from '../livedVignette.js';

export const spec = livedSpec({
  "id": "lived_planetary_mass_wake_reach_logic",
  "title": "PIN ON THE PLANETARY MASS",
  "factionId": "faction_reach",
  "start": "spawn",
  "cast": [
    {
      "role": "hull_0",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": 0,
      "dz": 0,
      "scanLabel": "SLIP 1"
    },
    {
      "role": "hull_1",
      "archetype": "reaver_pirate",
      "factionId": "faction_reach",
      "dx": -150,
      "dz": 90,
      "scanLabel": "SLIP 2"
    }
  ],
  "choices": [
    {
      "id": "a",
      "label": "Park the pin beside the receiver",
      "playerLine": "I set the pin inside twenty of your receiver hull and hold it dead slow for the count."
    },
    {
      "id": "b",
      "label": "Sponsor relief — 12 cr, then close in slow",
      "playerLine": "Take 12 cr, SLIP — send the relief to Planetary Mass; I close your hull dead slow for the hand-off."
    },
    {
      "id": "c",
      "label": "Decline and depart",
      "playerLine": "Not my work, SLIP — my hull is leaving Planetary Mass."
    }
  ],
  "timeoutChoice": "c",
  "story": {
    "motion": "face",
    "prop": {
      "id": "prop",
      "verb": "prop",
      "scanLabel": "PIN",
      "dx": 170,
      "dz": -100,
      "radius": 9,
      "mass": 48,
      "next": "hail"
    },
    "hail": "SLIP: Your wake crossed the pin marker at Planetary Mass. Log it or clear it. — PIN ON THE PLANETARY MASS.",
    "silentBeats": 4,
    "work": "SLIP: Tow the pin over — a hundred-twenty of drag — and park it inside twenty of the receiver, under two for a four-count. — PIN ON THE PLANETARY MASS.",
    "physical": {
      "isToll": false,
      "grantA": 18,
      "chargeB": 12,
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
          "at": "hull_0",
          "dist": 20,
          "maxSpeed": 2,
          "holdS": 4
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
        "a": "SLIP: Time ran out on the work ask — PIN ON THE PLANETARY MASS. Nothing owed either way — the lane forgets it.",
        "b": "SLIP: The 12 cr stays spent — the relief still runs on your credit at Planetary Mass; the close-in just never came — PIN ON THE PLANETARY MASS.",
        "c": "SLIP: Time ran out on the work ask — PIN ON THE PLANETARY MASS. Nothing owed either way — the lane forgets it."
      }
    }
  }
});

export const encounterOrder = 418;
export const trigger = deepFreeze(livedTrigger(spec.id, "planetary_mass"));
export const runtime = lazyVignette(spec);
export default defineEncounter(trigger, {
  "shape": {
    "situation": "wake",
    "place": "planetary_mass",
    "twist": "logic",
    "actor": "faction_reach"
  },
  "livedVignette": true,
  "motive": "lane_courtesy",
  "engagementTrigger": "hailed",
  "title": "PIN ON THE PLANETARY MASS",
  "primaryLine": "SLIP: Your wake crossed the pin marker at Planetary Mass. Log it or clear it.",
  "factionId": "faction_reach",
  choices: spec.choices,
  "timeoutChoice": "c",
  "receipts": {
    "a": "The pin sits parked inside twenty of the receiver at Planetary Mass, delivered dead slow. — PIN ON THE PLANETARY MASS.",
    "b": "12 cr funded the relief call — SLIP sends the shift at Planetary Mass on your credit. — PIN ON THE PLANETARY MASS.",
    "c": "You left Planetary Mass. The work stayed with the crew that owned it. — PIN ON THE PLANETARY MASS."
  },
  "livedRotation": true,
  "livedPhysical": {
    "recipeId": "park_tight",
    "hasProp": true
  }
});
