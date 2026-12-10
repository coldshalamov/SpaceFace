# fh2-perf-graph-no-normal-pass: The render graph drops its normal replay pass: AO reads depth-derived normals; MSAA only on High

- **Player gets:** High preset (and any preset that later adds AO) stops replaying the whole draw list for normals, freeing main-thread submission.
- **Design call:** Delete the second world submission (spaceRenderGraph.js:529-565). Reconstruct view-space normals in the AO shader from the bound scene depth texture (XeGTAO style). Scene samples come from the preset table (0 except High), which fh2-perf-bloom-size-table lands; this job only deletes the normal pass.
- **Build:**
1. Depth-derived normals in the AO shader.
2. Delete the normal pass and targets.
3. (Moved: the scene-sample table lands in fh2-perf-bloom-size-table, which this job now depends on.)
- **Files:** src/render/post/spaceRenderGraph.js, src/render/renderer.js, test/space-render-graph-gpu.test.mjs, test/space-render-graph-cas-program.test.mjs. **Lane:** render
- **Deletes:** graphNormal and graphNormalShadow passes.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench, fh2-perf-bloom-size-table, fh2-perf-frame-bench-gpu
- **Wave:** 5 (performance stage 7, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300 at High, 1920x1080; draw census.`
- Before number (source): graphNormal pass ms (2.53 ms in 10_ENGINE) and draw calls, once.
- Target: Normal pass gone; draw calls at most 60 percent of before.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 90 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-frame-bench-gpu: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
