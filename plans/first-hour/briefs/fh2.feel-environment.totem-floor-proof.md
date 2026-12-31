# fh2-feel-environment-totem-floor-proof · Towing the Arc Coil

The pilot can trail a live coil through a pack, turn hard to sweep it wide, or cut it loose and let it skid. The Foundry and the Vesta Forge yard use [the same coil](../../../src/data/hazardTotems.js). A light enough tow leaves room to steer. The discharge still depends on where the pilot puts it.

## Why change the mass?

The old speed estimate came from a different flight model. On the same five-leg Foundry course, the starter gave up almost a third of its speed. The 36 t coil brings the cost back inside the existing range of 7–19% without changing thrust, grip, charged reach or the test tolerance.

| Headless comparison | Free mean | Towing mean | Speed lost |
| --- | ---: | ---: | ---: |
| 62 t at 79d9405b9d | 136.0 WU/s | 94.5 WU/s | 30.5% |
| 36 t on 5112119385 | 136.0 WU/s | 125.5 WU/s | 7.7% |

[The floor test](../../../test/hazard-totem-floor-law.test.mjs) compares loaded and free flight, repeats the tow from the same seed and checks skid, rest and discharge. [The yard test](../../../test/hazard-adventure-site.test.mjs) checks the actual mass and movement in Adventure. These establish the physics. In motion, the useful question is whether a pilot can put the coil through a second group with a turn they chose.
