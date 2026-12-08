# fh2-feel-environment-cryo-warmth-read: Frost builds on your hull as the cold takes your helm

- **Player gets:** Cold shows on you: frost creeps over your ship's hull the longer you sit in a freeze channel and melts off in the warm lee of a wreck. Warm wrecks glow warm and shimmer; the reactor plume lights the hulls that cross it.
- **Feel / skill / environment:** Feel: you feel the cold through the picture, because the helm is what cold steals (0.35 control) and the frost is its readout. Skill: the frost level is a gauge a good pilot reads without a HUD bar. Environment: warm and cold are visible properties of places, so the shelter is findable at a glance.
- **Design call:**
  - Judge Cryo by its own identity (still, graveyard, cold). The sky (frozen planet limb) is good and stays.
  - The cold state is already a status plus a control scale from `applyCryoDrift`; the render reads it (no new sim state). Frost is a per-hull overlay value 0..1 rising over 4 s of cold and falling over 2 s in a warm zone, applied as a mask on the hull material's detail map through the existing hull overlay slot (the one wear and damage use), never a ring or halo. A phone-size frame must still read it at 30 px hull size.
  - Warm islands: warm-colour rim light on wreck faces inside `warmRadius` and a shimmer quad above hot plates; the plume draws warm light on hulls inside its width through the event-light pool.
- **Build:**
  1. Add the frost overlay driver reading the cryo status from the presentation record.
  2. Add warm rim light and shimmer to the warm islands in `cryoSet.js` and `spaceArenaKit.js`.
  3. Shoot stills of a ship at 0, 2 and 4 s in a channel and at a warm lip; open and judge.
- **Files:** `src/render/arenaSets/cryoSet.js`, `src/render/arenaSets/spaceArenaKit.js`, `src/render/arenaSets/spaceStageSet.js`. Read only: `src/data/cryoLevel.js`, `src/systems/cryoDriftArena.js`, `test/cryo-weather-read.test.mjs`. **Lane:** render
- **Deletes:** Any flat tint or text readout of cold the stills show duplicating the frost (named in the report).
- **Done means on:** Frost and warmth read in Cryo Graveyard on the ordinary route with no setting. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** world-stills Cryo (channel, lip, plume), open and judge; node --test test/cryo-weather-read.test.mjs. Never a game boot.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-cryo-mass-and-rim, fh2-feel-environment-lagrange-core-read
- **Wave:** 3
