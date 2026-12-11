# fh2-content-hull-first-chains-wire-params: the Mule's three rams and the Pelican's hazard lane actually happen

- **Player gets:** Mule step 1 ("Ram the gate dodger") needs three rams before it settles; Pelican step 2 ("Catch the drifting claim-rim buoy") spawns its buoy drifting inside a hazard lane. Today `ramCount` and `hazardLane` on those steps in `src/data/starterJobs.js` are written and read by nothing (the pay half of fh2-content-first-hour-hull-first-chains landed at 704267378b8).
- **Design call:** The step params stay the data. The missions board's bounty and tow objective code reads them: `ramCount` counts ram kills on that step's runner wave before the step settles; `hazardLane` places the buoy's spawn on an existing hazard lane (reuse the lane data the Helios claim rim already has; do not author new lanes).
- **Build:** 1. Find where `bounty_hunt` and `tow_recovery` steps become live objectives (missions system and `src/systems/missionObjectiveOps.js`). 2. Read the two params there. 3. One test per param through the real board, as `test/starter-job-pay.test.mjs` does.
- **Files:** `src/data/starterJobs.js`, `src/systems/missionObjectiveOps.js`, `src/systems/missions.js`, `test/starter-job-params.test.mjs`. **Lane:** sim
- **Done means on:** the Helios board, a Mule or Pelican player's first jobs.
- **Check:** `node --test test/starter-job-params.test.mjs test/starter-job-pay.test.mjs`; `npm run -s check:sim:quick` twice, same hash.
- **Budget:** 60 minutes.

## Wiring audit 12-10 23:40

Commit 9ba0a899c9a carried this job's `[fh2:...]` tag on a brief-only change, so `fh2-status` counted `fh2-content-hull-first-chains-wire-params` as landed while `ramCount` and `hazardLane` are still read by nothing (`git grep ramCount -- src` finds only `starterJobs.js`). The open job is **`fh2-wire-hull-params`**. Take this brief as written. Tag the landing commit `[fh2:fh2-wire-hull-params]` and make sure it changes the `src/systems` files named above, not only the brief.
