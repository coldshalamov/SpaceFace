# fh2-engine-sim-38: Every system that runs "every Nth tick" says so in one place

- **Player gets:** Nothing visible; slow systems run on a declared cadence, so nobody can add another private clock.
- **Feel / skill / environment:** Feel: even load across ticks. Skill: none. Environment: none.
- **Design call:**
  - Absorbs engine.schedule-cadence-one. `strideDt` and ad-hoc `tick % N` checks (17 `strideDt` calls in 10 files, plus per-system modulo checks) become `cadence` rows in schedule.js; the stepper passes the accumulated dt on the fixed phase tick. Phases are staggered so no tick carries every slow system at once.
  - Delete `activityScheduler.js` after its 11 importers (job 37 list) have moved; `shouldOwnerThink` is gone with the stack (job 28), so this job lands after job 28 or keeps the export; the lead orders it after 28 in the chain.
  - Replay-moving (stagger changes which tick a slow system runs).
- **Build:**
1. Add cadence rows and the phase stagger; replace strideDt call sites.
2. Delete activityScheduler.js and its tests.
3. Test: each slow system receives the same total dt over 1,800 ticks as before.
- **Files:** src/sim/schedule.js (created by job 37), src/core/activityScheduler.js, src/world/activityRuntime.js, src/systems/secondRinse.js, test/schedule-cadence.test.mjs (new). **Lane:** sim
- **Deletes:** activityScheduler.js and strideDt.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/schedule-cadence.test.mjs; lock into a private dir; the lead re-records. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-38), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-37, fh2-engine-sim-23, fh2-engine-sim-28, fh2-engine-sim-36
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
