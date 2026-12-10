# fh2-u-juno-rival: Juno Castellane takes the jobs you skip, and towns credit her for them

- **Player gets:** Turn down a job and a few days later someone else did it: Juno, and the town says so. Skipped work has a consequence that does not punish you.
- **Design call:** A named rival in three towns. When a board job expires unclaimed, with some chance Juno is credited with it: the town's next hail mentions her and the job is gone. She never blocks a job you have accepted. Deterministic from the save seed and clock (state.rng, state.simTime).
- **Build:**
  1. In src/systems/missions.js on job expiry roll (seeded) whether Juno takes it; record it in the save.
  2. Reuse the existing Juno plant encounters for her bark line in the credited town.
  3. Add test/u-juno-rival.test.mjs: an expired job can be credited to her; an accepted job never is.
  4. Save: a new optional ledger field with a default for old saves.
- **Files:** src/systems/missions.js, src/systems/plants/pl20JC.js, test/u-juno-rival.test.mjs. **Lane:** sim.
- **Done means on:** Skipped jobs in a normal save are sometimes credited to Juno and the town says it. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-juno-rival.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
