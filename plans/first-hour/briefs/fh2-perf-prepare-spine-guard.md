# fh2-perf-prepare-spine-guard: prepareFrame has one frame-level guard in place of about 40 tryPresentedCall wrappers

- **Player gets:** A shorter frame with no per-step wrapper closures.
- **Design call:** One try/catch at frame level replaces the tryPresentedCall wrappers (renderer.js:2612). Delete the dead replyApplySpentMs read (:34038) and the per-frame dispose-registration probe (partsLibrary.js:680). This job is one piece of fh2-perf-prepare-spine, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-prepare-spine.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Replace the wrappers with one frame-level guard.
2. Delete the dead read and the probe.
3. Run the frame bench.
- **Files:** src/render/renderer.js, src/render/partsLibrary.js, src/render/presentationQueries.js. **Lane:** render
- **Deletes:** The tryPresentedCall wrappers, the replyApplySpentMs read and the dispose probe.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-perf-prepare-spine-wallets, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 4 (performance stage 5, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700 at medium`
- Before number (source): prepareFrame p50, p99 and heap growth per frame, once before.
- Target: tryPresentedCall git-greps to 0; heap growth per frame lower; p50 and p99 fall past noise.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 70 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
