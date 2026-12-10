# fh2-engine-sim-37: The order the world runs in is one readable list

- **Player gets:** Nothing visible; the seven private clocks that decide who runs each tick collapse into one table, so ordering bugs stop being possible by accident.
- **Feel / skill / environment:** Feel: steadier timing. Skill: none. Environment: none.
- **Design call:**
  - plans/first-hour/briefs/rebuild.C-system-schedule.md stage 2 with critic fixes 5, 6 and 7: `src/sim/schedule.js` is the one literal ordered step list with each system's mode scope, clock, cadence and declared read/write sets; it replaces the order and clock exports of authoritativeSystemManifest.js (TABLE_CLOCK_IDS, NEAR_CLOCK_IDS, CALENDAR_CLOCK_IDS, SYSTEM_CLOCK, getSystemClock, systemCadenceTicks). The claim is 0 ms; the gate is parity and exactness (critic fix 6). Keep both stepper paths (measured and unmeasured).
  - Importers to move (critic fix 7, not the brief's count): activityScheduler.js has 11 src importers, including src/ai/stack.js:20 (`shouldOwnerThink`; keep it exported from schedule.js until job 28 deletes the stack) and src/world/activityRuntime.js:30; the manifest's clock exports are imported by bootSystemInit.js, registryLifecycle.js, secondRinse.js, sim.js, scripts/engine/inventory.mjs and about 25 tests (TABLE_CLOCK_IDS 8, getSystemClock 10, SYSTEM_CLOCK 5); `strideDt` is 17 calls in 10 files; two scripts (probe-catchup-cost.mjs, scratch-genie-packets.mjs) import activityScheduler.
  - Replay-exact: the execution order is byte-identical to today (a test dumps the per-tick queue order for 600 ticks of each mode before and after).
- **Build:**
1. Write schedule.js from the live manifest order (generated once, then hand-owned); move the importers listed.
2. Test: queue order equals the pre-change dump in every mode.
- **Files:** src/sim/schedule.js (new), src/runtime/authoritativeSystemManifest.js, src/core/catchupPolicy.js, src/core/activityScheduler.js, src/core/bootSystemInit.js, src/runtime/registryLifecycle.js, src/systems/secondRinse.js, src/core/sim.js, scripts/engine/inventory.mjs, test/schedule-order-parity.test.mjs (new). **Lane:** sim
- **Deletes:** The manifest clock tables (kept as re-exports for one step, removed in job 38).
- **Done means on:** On: the stepper reads schedule.js. No flag, no default-off switch.
- **Check:** node --test test/schedule-order-parity.test.mjs and the manifest tests; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-31, fh2-engine-sim-23
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
