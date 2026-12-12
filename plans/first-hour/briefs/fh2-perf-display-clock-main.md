# fh2-perf-display-clock-main: Main presents at gameNow minus D between the bracketing pair, driven by targetTick and publishedTick header words

- **Player gets:** A 100 ms main-thread stall pauses the world with the picture instead of letting enemies hit you blind.
- **Design call:** Header targetTick/publishedTick words in the render table (the worker stamps publishedTick; it still steps on its current accrual until the final piece). Main FrameClock per INVARIANTS I2: gameNow in 1/12000-tick integer sub-ticks, advance min(realDt, 50 ms) x timeScale, allow one actual scaled frame of demand beyond the last completion, capped at three steps and at least the nominal interpolation delay D = clamp(60/refresh, 1, 3), present the pair (floor, ceil) at gameNow minus D, hold at the newest tick, never extrapolate. Main writes targetTick. One writer of presentationRunner.js and worldFrame.js. Do not wire timeScale to pace assist (owner call). This job is one piece of fh2-perf-display-clock, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-display-clock.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Header targetTick/publishedTick words.
2. Main FrameClock per I2 in clock.js, presentationRunner.js, worldFrame.js.
3. Five synthetic traces as a node test: steady 60 Hz, 144 Hz, 30 Hz, one 200 ms stall, hidden-then-visible.
- **Files:** src/core/clock.js, src/core/renderTable.js, src/render/worldFrame.js, src/core/presentationRunner.js, src/core/wholeSimBrowserWorker.js, test/frame-clock-traces.test.mjs. **Lane:** render
- **Deletes:** The main-side wall-time present clock.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-worker-single-publish, fh2-engine-render-fence-delete, fh2-engine-render-gpu-frame-split, fh2-perf-frame-bench
- **Wave:** 3 (performance stage 4, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node --test test/frame-clock-traces.test.mjs`
- Before number (source): None for pacing; the traces fail on the old loop, once before.
- Target: Bracketing pair published in at least 99 percent of steady frames; demand bounded by one delivered interval or D, whichever is greater, capped at three ticks; no frame advances presented time by more than its interval after recovery.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
