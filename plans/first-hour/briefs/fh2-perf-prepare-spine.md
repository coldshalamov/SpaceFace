# fh2-perf-prepare-spine: prepareFrame becomes one straight-line spine of named steps (read table, camera, instance feed, closed-list roots, VFX)

- **Player gets:** Spawn and sector bursts stop draining rebind and pack wallets inside the presented frame; the frame is a short fixed sequence. Replaces frame-budget-one-ledger, which would have governed work that must not exist in flight.
- **Design call:** Rewrite prepareFrame (renderer.js:33600-34225) as named steps called directly: read the table, update the camera, write the instance feed, update closed-list roots, advance VFX. One try/catch at frame level replaces about 40 tryPresentedCall wrappers (:2612). Delete the stepped rebind and fence-pack iterators, paced and forced wallets, the frame-task lane, the dead replyApplySpentMs read (:34038) and the per-frame dispose-registration probe (partsLibrary.js:680). No admission work runs in flight.
- **Split (2026-12-09):** this job is the final piece of a split of the original 150-minute job. Earlier pieces: fh2-perf-prepare-spine-wallets and fh2-perf-prepare-spine-guard (the deletions). This piece owns the p50 gate, now 1.5 ms p50 and 3 ms p99 (stage 5 sized to a 10 ms main-thread total). The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Rewrite prepareFrame (renderer.js) as the named steps called directly: read the table, update the camera, write the instance feed, update closed-list roots, advance VFX.
2. Run the frame bench and write the numbers into PERFORMANCE-PLAN.md section 2.
- **Files:** src/render/renderer.js. **Lane:** render
- **Deletes:** The tryPresentedCall wrappers, wallets and frame-task lane.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-fence-delete, fh2-engine-render-facade-copy-delete, fh2-engine-render-in-flight-build-queue-delete, fh2-engine-render-residency-fold, fh2-engine-render-instance-flip-delete, fh2-perf-frame-bench, fh2-perf-prepare-spine-guard, fh2-perf-main-lane-bench
- **Wave:** 4 (performance stage 5, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700 at medium`
- Before number (source): prepareFrame p50, p99 and heap growth per frame, once before.
- Target: prepareFrame p50 at most 1.5 ms and p99 at most 3 ms at swarm12 once the instance flip has landed; zero allocation per frame.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
