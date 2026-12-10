# fh2-perf-main-lane-bench: A headless main-lane bench measures reply apply, publisher, fence and facade cost per frame with no GL

- **Player gets:** Nothing directly. It sizes the share of the 49 ms before-draw slice that is publication and apply, and judges fence-delete and facade-copy-delete.
- **Design call:** Drive the real worker step through leanWorkerHarness for 600 ticks of the swarm6 tape, with the real simLaneMain, presentationPublisher, snapshotFence and presentationWorld consuming replies. Print main-thread ms and bytes allocated per frame for reply fold, reconcile, event replay and publication.
- **Build:**
1. Build the bench on the harness.
2. Run once at HEAD; record the baseline.
- **Files:** scripts/engine/main-lane-bench.mjs, scripts/test-kit/leanWorkerHarness.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0 (performance stage 1, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/main-lane-bench.mjs --scene=swarm6`
- Before number (source): None exists; this job records it.
- Target: Prints ms and bytes per frame; two runs agree within 15 percent.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 70 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
