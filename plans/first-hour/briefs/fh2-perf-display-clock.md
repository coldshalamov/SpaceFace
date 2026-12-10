# fh2-perf-display-clock: The worker steps fixed 60 Hz ticks toward targetTick with Atomics.waitAsync; wall accrual and wake machinery are deleted

- **Player gets:** A 100 ms main-thread stall pauses the world with the picture instead of letting enemies hit you blind; no worker-timer beat against vsync; no dependence on Windows timer resolution on battery.
- **Design call:** Build INVARIANTS I2, both halves. Main writes targetTick into the render-table header; the worker waits with Atomics.waitAsync (postMessage nudge where missing), steps fixed 60 Hz ticks while tick is below targetTick (at most 3 per wake), writes publishedTick, and records intent after draining the input ring. Main: gameNow in 1/12000-tick integer sub-ticks, advance min(realDt, 50 ms) x timeScale, clamp to publishedTick + D with D = max(1, 60/refresh), present the pair (floor, ceil) at gameNow minus D, hold at the newest tick, never extrapolate. Delete runLocalClockTick wall accrual (wholeSimBrowserWorker.js:1703-1725), the setTimeout and MessageChannel wake machinery (:1960-2020) and shed accounting. One writer of presentationRunner.js and worldFrame.js: this job runs after fence-delete. Pace assist (slow-motion floor) is an owner call; do not wire timeScale to it here. Replays are a port: judged plays the same.
- **Split (2026-12-09):** this job is the final piece of a split of the original 120-minute job. Earlier piece: fh2-perf-display-clock-main (header words and the main FrameClock). The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Worker wait loop (Atomics.waitAsync, postMessage nudge where missing) steps while tick is below targetTick, at most 3 per wake, writes publishedTick and records intent after draining the input ring.
2. Delete runLocalClockTick wall accrual (wholeSimBrowserWorker.js:1703-1725), the setTimeout and MessageChannel wake machinery (:1960-2020) and shed accounting.
3. Add the sixth trace (slow worker 25 ms/tick for 5 s) as a worker_threads test.
- **Files:** src/core/wholeSimBrowserWorker.js, src/core/simulationRunner.js, src/core/renderTable.js, test/frame-clock-traces.test.mjs. **Lane:** render
- **Deletes:** Wall-time accrual, wake machinery and shed accounting in the worker.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-worker-single-publish, fh2-engine-render-fence-delete, fh2-engine-render-gpu-frame-split, fh2-perf-display-clock-main, fh2-perf-frame-bench
- **Wave:** 3 (performance stage 4, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node --test test/frame-clock-traces.test.mjs (steady 60 Hz, 144 Hz, 30 Hz, one 200 ms stall, hidden-then-visible, slow worker 25 ms/tick for 5 s); played read-proof worldPace once per batch.`
- Before number (source): None for pacing; the traces fail on the old loop where it free-runs.
- Target: Bracketing pair published in at least 99 percent of steady frames; gameNow never above publishedTick + D; no frame advances presented time by more than its interval after recovery.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
