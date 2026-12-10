# fh2-perf-edge-aa: Integrated GPUs get edge anti-aliasing in the final present pass

- **Player gets:** Stair-stepping and edge crawl on thin neon trims and ropes disappear at native resolution; they read as shimmer and blur today.
- **Design call:** Integrated GPUs get no AA today (renderer.js:26642, presentPath.js:19-24). Not MSAA (cost class on this iGPU) and not TAA (chaotic top-down motion, no velocity buffer). Use FXAA 3.11 quality-12, edge threshold 0.125, subpixel 0.25, folded into the final present material: one pass does FXAA when the raster equals the buffer, CAS when below. Skipped when scene samples are above 0 (High). No new program family at runtime; warmed behind the veil with the other opening programs.
- **Build:**
1. Composite writes to rtPost; the present pass runs FXAA or CAS.
2. Warm it with the opening programs.
3. Open before and after stills at 100 percent.
- **Files:** src/render/bloom.js, src/render/cas.js, src/render/post/spaceRenderGraph.js, src/render/renderer.js, test/bloom-quality-tier-resize.test.mjs, test/space-render-graph-cas-program.test.mjs. **Lane:** render
- **Deletes:** Nothing; replaces the CAS-only present at native.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench, fh2-perf-frame-bench-gpu
- **Wave:** 2 (performance stage 3, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300 at 1920x1080/1080, composite pass ms; look: show --compare off vs on.`
- Before number (source): Present pass ms with FXAA off.
- Target: Present pass at most 0.6 ms; edges visibly clean in the opened PNG.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 90 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
