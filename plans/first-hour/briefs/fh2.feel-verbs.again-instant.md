# fh2-feel-verbs-again-instant: Death to Again is one key and fast

- **Player gets:** You die, Run Over opens quickly, press Enter, R or the button and the next run starts at once, with no long veil.
- **Feel / skill / environment:** Feel: arcade, no friction. Skill: players retry the same run to master it, so the loop must be near-instant. Environment: the arena the next run needs is already resident.
- **Design call:** Catalog ovh.death-again-instant. Facts checked in code: Again already answers Enter and R (crucible.js ~4124-4162, with a 0.7 s mash guard) and ends the killcam film first; the plate opens `RESULTS_DEATH_DELAY_S` = 1.2 SIM seconds after death (survivalResults.js:562, `dueSimTime`). Calls made: (1) `RESULTS_DEATH_DELAY_S` becomes 0.6. It stays on sim seconds (sim code never reads wall time, replays stay exact); the death slow-time of `death-beat` is wall-bounded (500 ms), so the plate lands about 0.9 s of wall time after the hit, once the slow has ended. (2) Again keeps going through `requestSharedCrucibleRun` (the one launch route, ~4285). When the Swarm sector is already loaded and the setup names the same arena the launch reuses it (reset run state, fresh seed, respawn the course) instead of rebuilding; the cold route remains the fallback only when the arena differs or is not resident, and its veil is cut to 300 ms or less. (3) The kill replay stays: `captureKillReplay` feeds the black box that makes the death's ghost (og.death-makes-a-job, `thinBlackBoxTape` at survivalResults.js:1103) and the killcam film is the Run Over backdrop, both consumed; deleting them would break the ghost, so nothing is deleted here (an earlier version of this brief wrongly called them unused). The 0.7 s mash guard is kept.
- **Build:**
  1. Change the delay constant and the test that pins it (`test/crucible-results.test.mjs` imports it).
  2. In the launch route find the veil/loading hold used for a same-arena restart; reuse the resident arena (reset path) and cap the cold veil at 300 ms.
  3. Test `test/run-over-again.test.mjs`: plate due at 0.6 sim seconds, Enter and R fire Again once, a same-arena Again does not rebuild the arena (spy on the loader).
  4. Because a restart touches run reset, seed and rng: run `npm run -s check:sim` and `node scripts/engine/behaviour-lock.mjs check`; if a replay containing a death moves, re-record it in a private dir and say so.
- **Files:** src/systems/survivalResults.js, src/ui/screens/crucible.js, src/ui/crucibleLaunch.js, test/crucible-results.test.mjs, test/run-over-again.test.mjs (new). **Lane:** screens
- **Deletes:** The 1.2 s delay and the long same-arena restart veil. (Not the recorder: see design call 3.)
- **Done means on:** Die in Swarm; press Enter. Lands switched on, no flag.
- **Check:** node --test test/run-over-again.test.mjs test/crucible-results.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check; node scripts/ui-bench.mjs --shot=run-over (open the PNG) and --walk. The Run Over build panel (`fh2-content-first-hour-run-over-build-and-again`, wave 3) edits crucible.js after this job.
- **Budget:** 60
- **Seat:** lane
- **Depends on:** none
- **Wave:** 1
