# Board refresh keeps earned jobs in one pass

`fh2-sector-mission-board-retained-single-pass` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change ensureBoard to classify previousSlots in one loop applying the same source expiry validation and cap rules into the same retained buckets in the same order, replacing roughly seventeen separate filter passes, while generated offers still follow retained onboarding and first-trade rows.

**Files:** `src/systems/missionBoardOps.js`, `src/systems/missions.js`, `test/sector-mission-board-retained-single-pass.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Refresh a busy mission board. Retain eligible offers in one pass, preserving order and expiries.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Board refresh keeps earned jobs in one pass · `node --test test/sector-mission-board-retained-single-pass.test.mjs`
