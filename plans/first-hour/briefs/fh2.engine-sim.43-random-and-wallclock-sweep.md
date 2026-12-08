# fh2-engine-sim-43: The sim keeps its clock clean: a test fails any new wall-clock or Math.random read

- **Player gets:** Nothing visible; a recorded run keeps replaying exactly on any machine, so "plays the same" stays trustworthy.
- **Feel / skill / environment:** Feel: reproducible fights. Skill: a seed always means the same challenge. Environment: none.
- **Design call:**
  - Correction at HEAD (the critic asked for a named first batch; the batch is empty): the dossier's 157 Date.now and 147 Math.random in src/systems is stale. `git grep -c` at HEAD finds Math.random, Date.now or new Date in src/systems only in telemetry.js (6), survivalRecords.js (5), sectorSim.js, input.js, achievements.js (2 each) and single hits in world.js, survivalRun.js, scramblePlant.js, nearMissPlant.js, mining.js, gamepad.js, beltEmpireSystem.js, automation.js and a few plant files; src/core has them only in frame, boot, profiler and presentation files plus rng.js. survivalWave, survivalRewards, swarmChain, swarmDrops and swarmElites have zero hits. The conversion sweep is done, so this is no longer a deepseek bulk edit and no gameplay draw order changes.
  - What remains is to stop regression. Add `test/sim-clock-clean.test.mjs`: it scans src/core, src/systems, src/sim, src/ai and src/combat for `Math.random(`, `Date.now(` and `new Date(` and fails on any hit outside an allowlist stored in scripts/engine/ratchets.json under `simWallClockAllow` (each entry carries a reason: telemetry, input timestamp, save-record timestamp, profiler, boot). An entry whose file no longer reads the clock fails as stale, so the list only shrinks. Hits inside the sim step (world.js, sectorSim.js, mining.js, automation.js, beltEmpireSystem.js, the plant files) are reported by line; any that is cosmetic converts to `hashUnit(state.seed, state.tick, id, site)` (src/ai/contracts.js:212) or `state.simTime`, and any that is a gameplay roll stays on the list with the reason "gameplay order, convert with a re-record".
  - scripts/check-one-world-clock.mjs is the render-side check and is red at HEAD on three render files (feel.js stale ALLOW, instanceLayer/leanBodies.js:452, renderer.js pin 33 vs 18); the render lane owns those and this job does not touch them.
- **Build:**
1. Write the scan test and generate `simWallClockAllow` with a reason per entry.
2. Convert only cosmetic sim-step hits; list the rest.
- **Files:** test/sim-clock-clean.test.mjs (new), scripts/engine/ratchets.json. **Lane:** sim
- **Deletes:** Non-deterministic reads in any converted file.
- **Done means on:** On; the allowlist only shrinks. No flag, no default-off switch.
- **Check:** node --test test/sim-clock-clean.test.mjs; npm run -s check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
