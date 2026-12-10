# fh2-perf-frame-bench: One fixed frame bench: world-stills time mode gives CPU phases, program switches and scene counts in seconds

- **Player gets:** Nothing directly. Every render and picture job gets a one-command before and after, and the first ever Balanced GPU frame number.
- **Design call:** world-stills already drives the real renderer headless on this laptop iGPU over frozen sim states. Add `time` (240 frozen frames at the medium preset and display buffer size: p50 and p95 of prepareFrame ms and drawPreparedFrame ms, draw calls, program switches counted inside opaqueStateSort, scene object count, matrixWorld updates per frame, heap growth per frame) and `gpu` (EXT_disjoint_timer_query through gpuTimers.js: median and p95 GPU ms per pass, with a --hide=particles|actors|deck|atmosphere group-suppress re-time). Fixed ids: foundry-r12-t300, foundry-r12-t700, adv-helios-traffic-t800, swarm-r1-t900, at WS_VIEWPORT=1920x1080, Balanced, WS_RESOLUTION=720 and 1080. This host runs the sim in the same realm, so it benches the draw path and prepare, never the worker publication path. host.mjs has another writer: use own-commit.
- **Split (2026-12-09):** this job is the final piece of a split of the original 100-minute job. The gpu mode moved to fh2-perf-frame-bench-gpu, which depends on this job. The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Add the time command and counters (240 frozen frames at the medium preset and display buffer size: p50 and p95 of prepareFrame ms and drawPreparedFrame ms, draw calls, program switches counted inside opaqueStateSort, scene object count, matrixWorld updates per frame, heap growth per frame).
2. Run once at HEAD and write the baseline numbers into PERFORMANCE-PLAN.md section 2.
- **Files:** scripts/engine/world-stills.mjs, scripts/engine/world-stills/host.mjs, src/render/opaqueStateSort.js. **Lane:** render
- **Deletes:** Nothing.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0 (performance stage 1, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700`
- Before number (source): None exists. This job records the first one.
- Target: Counters identical run to run; ms within 15 percent best of 3.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 60 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
