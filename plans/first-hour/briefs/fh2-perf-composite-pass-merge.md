# fh2-perf-composite-pass-merge: Fold the composite's separate full-screen passes into one graph pass

- **Player gets:** A cheaper last stage of every frame, so the 1080 picture can hold frame rate; the look stays the same.
- **Design call (lead, 12-11):** 1080 Balanced Foundry is 15.6 ms p50 against an 11 ms line and the composite is 5.7 ms of it. Do what a current engine does: one final uber-post pass. In `spaceRenderGraph.js` the end of the frame runs composite, then (filters on) photo grade, then CAS or FXAA present, each a full-screen draw with its own render target. Fold them into one graph pass where the inputs allow (grade and edge resolve/CAS read the composed colour; fuse them into the composite shader with defines, never extra runtime branches), delete the separate grade and present targets and materials that become unused, and keep slow-time mask, atmosphere composite and vignette intact. No new flags.
- **Look gate:** one before and one after still (`node scripts/engine/world-stills.mjs`, Foundry, same seed); open both; colour, edge sharpness and vignette unchanged.
- **Re-bench:** afterwards run once `WS_VIEWPORT=1920x1080 WS_RESOLUTION=1080 node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu foundry-r12-t300`; append the new composite and total p50 to PERFORMANCE-PLAN.md section 2.
- **Files:** src/render/post/spaceRenderGraph.js, src/render/post/postPresentation.js, src/render/post/postChainPlan.js, src/render/post/compositeSlowTime.js, test/render-graph-composite.test.mjs (new or existing graph tests), plans/first-hour/PERFORMANCE-PLAN.md.
- **Done when:** one pass between bloom/distortion and the screen on the default route; old passes deleted; graph tests green. **Budget:** 90 minutes. **Tier:** 2.
- **Then:** the manager flips `fh2-perf-native-default-flip` only if 1080 total is at most 11 ms; otherwise the next pass to cut is written into that brief.

## Changed approach (12-11 R3, BINDING)

Terra run 1 stopped with no code: a literal fusion of FXAA/CAS into the composite would recompute the whole composite per neighbourhood tap. Right: do not fuse neighbourhood-sampling passes. Two slices, one commit each, do slice 1 and 2 in this run:
1. Fold the photo-grade pass into the composite shader (per-pixel, no neighbourhood: a define), delete the grade target, material and pass. FXAA/CAS stay a separate present pass that reads the composed colour.
2. Cut the composite shader's own cost (5.7 ms at 1080 Balanced): count its texture taps (bloom pyramid levels, atmosphere composite, slow-time mask, distortion) and remove redundant ones: one bilinear tap per bloom level, hoist per-pixel constants to uniforms, skip atmosphere/mask work behind defines when the layer is inactive. Look must stay the same (one before/after still, opened).
Report in the receipt which passes remain and the composite shader tap count before and after.
