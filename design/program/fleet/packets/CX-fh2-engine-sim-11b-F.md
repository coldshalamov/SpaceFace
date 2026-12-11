# CX-fh2-engine-sim-11b-F — fix round: bolt slots are released when a save loads or a new run starts
**Changes:** keeps the projectile store from leaking slots across loads and new runs.
**Number:** after save load and after a new-run roster clear, no old bolt still owns a store slot.
**Budget:** 40 minutes.

Manager note: implement now, in this run. Commit your exact paths with git commit -m "<msg> [fh2:fh2-engine-sim-11b]" -- <paths>.

Refutation of commit 73b0a514c6f (11b) found a real leak: the direct roster clears in `src/save/saveSystem.js` (around lines 9091-9110, the save clear before persistent respawn) and `src/core/newGameBoot.js` (around 249-263, new-run roster clear) bypass the central slot release in `src/core/coreSystem.js` (around 839 and 886), so old bolts keep owning store slots (repeated transitions grow the store past 8192 rows and flip projectile flight from WASM to JS). Fix: route those clears through the same release (or release every bound slot of the removed bolts there; or clear the store when the roster is cleared wholesale), without a second mechanism. Test through the live producers: fire a bolt, serialize, run the save clear and persistent respawn, step once: the old slot is free and the restored bolt reuses a slot (no growth); same after the new-run roster clear. Keep CRLF endings in files that have them; small diffs. Files: src/save/saveSystem.js, src/core/newGameBoot.js, src/core/coreSystem.js, src/core/projectileStore.js, test/projectile-store.test.mjs. Do not run check:sim.
