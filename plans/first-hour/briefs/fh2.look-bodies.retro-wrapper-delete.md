# fh2-look-bodies-retro-wrapper-delete: Delete the uncalled retro-jet wrapper; the live path is applyPlayerRetroVolume

- **Player gets:** Nothing visible changes; the brake jets already run through the one live function.
- **Feel / skill / environment:** Feel: unchanged. Skill: unchanged. Environment: unchanged.
- **Design call:**
  - `updatePlayerRetroVolume` (src/render/thruster/systems/playerRetroVolume.js:204) is a wrapper nobody calls in play; vfx.js drives `applyPlayerRetroVolume` directly (vfx.js ~14922 and ~14969). Only test/pq-193-02-reverse-jets.test.mjs calls the wrapper. Delete the wrapper and rewrite that test to call `applyPlayerRetroVolume(volume, sockets, peak, dt, a11y, params)` with the same actuators it already builds.
  - vfx.js is NOT edited by this job.
- **Build:**
1. Delete `updatePlayerRetroVolume` and any helper only it used from playerRetroVolume.js.
2. Rewrite test/pq-193-02-reverse-jets.test.mjs lines ~87 and ~105 to compute sockets and peak the way the wrapper did, then call applyPlayerRetroVolume; keep every assertion about the brake-jet result.
3. `git grep -n "updatePlayerRetroVolume"` must return nothing.
- **Files:** src/render/thruster/systems/playerRetroVolume.js, test/pq-193-02-reverse-jets.test.mjs. **Lane:** render
- **Deletes:** updatePlayerRetroVolume.
- **Done means on:** Always; the live function is untouched.
- **Check:** node scripts/test-kit/own-tree.mjs --own=<the two files> -- node --test test/pq-193-02-reverse-jets.test.mjs test/thruster-continuity.test.mjs
- **Budget:** 20 minutes. **Seat:** zcode
- **Depends on:** nothing
- **Wave:** 1
