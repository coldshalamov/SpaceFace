# fh2-engine-sim-51: The burst caps are pinned, so a later change cannot bring the long steps back

- **Player gets:** Nothing new on screen; the smooth big fights of jobs 45, 47, 48, 48b and 49 (and 50 when it lands) stay smooth because a change that removes a cap or lets a burst through stops at the check.
- **Feel / skill / environment:** Feel: smoothness protected. Skill: none. Environment: none.
- **Design call:**
  - Job 10's budget table gates deterministic counters, never milliseconds, because a wall-time gate on this machine fails honest changes (job 10's rationale, accepted). Burst caps are exactly that kind of counter: the most work any one tick may do.
  - Add a `maxPerTick` section to `design/program/engine/budget.json` per scene (swarm6, swarm12, adventure): spawn units admitted (cap 16, job 45), body mints and removals (12 and 8, existing), family bolts scanned (256) and mines (64) (job 47), combatants ensured (8) and rescan touched (job 48), action starts (16) (job 48b), cosmetic receipts fanned out (48) and published bodies (64) (job 49). Job 50 adds its own two rows (AI rows thinking 12, rows perceiving) to this section when it lands, so this job does not wait for it. The bench records the observed per-tick maximum of each (its `--profile` counters) and the comparator fails when any observed maximum exceeds its cap, or when a counter row is missing.
  - The per-row millisecond `max` of `fields.publish`, `actions`, `sg02.publish`, `physics.impacts.fanout`, `tacticalAI` and `tacticalAI.sensors` print as advisory rows (never the exit code) with the run-to-run machine note, and the lead reads them once per landed batch.
  - Each of jobs 45, 47, 48, 48b, 49 and 50 adds its own exported cap constant, its own diag counter and a test line that fails if its constant is removed (so a cap cannot be quietly removed while this job waits); this job only reads those counters into the bench output and the comparator.
- **Build:**
1. Bench: collect the per-tick maxima from the diag fields into `bench-sim-fight --profile` output.
2. budget.json `maxPerTick` section and the comparator rule in scripts/engine/budget-check.mjs.
3. Test: synthetic bench outputs (at cap, over cap, missing row) in test/budget-check.test.mjs.
- **Files:** scripts/bench-sim-fight.mjs, scripts/engine/budget-check.mjs, design/program/engine/budget.json, test/budget-check.test.mjs. **Lane:** sim
- **Deletes:** nothing; it closes the loop on the caps.
- **Done means on:** Part of the always-on budget check.
- **Check:** node --test test/budget-check.test.mjs; node scripts/engine/budget-check.mjs against a saved bench JSON.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-10, fh2-engine-sim-45, fh2-engine-sim-47, fh2-engine-sim-48, fh2-engine-sim-48b, fh2-engine-sim-49
- **Wave:** 2

## Changed approach (12-11 P2)
Terra stopped (7.7 min, no code): the counters this job reads do not all exist. Missing producers: `spawnUnitsThisTick` in the spawn ledger (src/core/coreSystem.js), per-tick mint and removal counts in src/core/sg02DynamicBodyOwner.js, and a numeric cap for the combat rescan (it is ceil(roster/30), a formula, not a number); job 49's 48-receipt cap lives at aftermathWrecks (the capped-consumer counter), not at physics fan-out. Do it in two steps: (1) add those diag counters at their producers (the files named here), each with the cap constant exported and a test line; (2) then this job's bench rows, budget.json `maxPerTick` and the comparator, with the combat rescan row expressed as a formula-derived max per scene, and the 49 row read from the aftermathWrecks counter.
