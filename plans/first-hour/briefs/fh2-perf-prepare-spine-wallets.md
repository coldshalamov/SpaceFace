# fh2-perf-prepare-spine-wallets: prepareFrame no longer runs admission work: stepped iterators, wallets and the frame-task lane are deleted

- **Player gets:** Spawn and sector bursts stop draining rebind and pack wallets inside the presented frame.
- **Design call:** Delete the stepped rebind and fence-pack iterators, the paced and forced wallets and the frame-task lane (frameTaskScheduler.js). No admission work runs in flight. This job is one piece of fh2-perf-prepare-spine, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-prepare-spine.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Delete the iterators and wallets and their callers in renderer.js.
2. Delete frameTaskScheduler.js and the frame-task lane.
3. Run the frame bench.
- **Files:** src/render/renderer.js, src/core/frameTaskScheduler.js. **Lane:** render
- **Deletes:** Stepped iterators, paced and forced wallets, the frame-task lane.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-fence-delete, fh2-engine-render-facade-copy-delete, fh2-engine-render-in-flight-build-queue-delete, fh2-engine-render-residency-fold, fh2-engine-render-instance-flip-delete, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 4 (performance stage 5, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700 at medium`
- Before number (source): prepareFrame p99 and heap growth per frame, once before.
- Target: Counter: wallet, iterator and frame-task symbols git-grep to 0; p99 and heap growth fall past noise. The p50 gate belongs to the last piece.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
