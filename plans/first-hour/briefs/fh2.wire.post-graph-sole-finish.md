# fh2-wire-post-graph-sole-finish: Delete the dead bloom and native post routes the graph-sole commit left behind

- **Player gets:** One picture path with no second post route left to drift (built-but-off row 12). `02727f99b03` (tagged `fh2-engine-render-post-graph-sole`) only moved the asteroid work screen onto the graph. The job's own Deletes line ("bloom route, native route, composite wrapper selector") was not done.
- **Evidence:** `_selectPostRoute()` in src/render/renderer.js (~line 11000, search `_selectPostRoute() {`) already returns `POST_PROCESS_ROUTE.GRAPH` unconditionally, yet `POST_PROCESS_ROUTE.BLOOM` and `.NATIVE` are still compared at renderer.js lines near 7979, 10389, 13345, 13364, 14064, 16187, 16848, 18327, 19453, 20101, 33771, 33828, 33961. src/render/AGENTS.md:50 still says the graph "is opt-in. The default present is bloom.js".
- **Design call:** The graph is the only route. Delete the `BLOOM` and `NATIVE` members of `POST_PROCESS_ROUTE`, every branch that tests them (keep the GRAPH arm, drop the else arms), `selectGpuDrawTimingPolicy`'s bloom-passes arm, and `_selectPostRoute` itself (callers use the graph directly). In bloom.js delete the wrapper presentation path only the removed branches called; keep what the graph still imports (the hardened compile wait `compileScenePipelinesForRenderTarget`, `recordMountedRootForUnreadyScan`), and if those are the only survivors, move them into a render helper and delete bloom.js when no importer remains. Fix the AGENTS.md line to say the graph is the one post pipeline. Rewrite tests that pinned the old routes with the new rule in their message.
- **Files:** src/render/renderer.js, src/render/bloom.js, src/render/post/spaceRenderGraph.js, src/render/AGENTS.md, src/render/asteroidMotionPresentation.js, src/render/compilePipelinesSafely.js, test/space-render-graph-gpu.test.mjs, test/bloom-packed-hdr.test.mjs, test/slow-time-mask.test.mjs, test/bloom-unready-draw-guard.test.mjs
- **Lane:** render. **Budget:** 60 minutes. **Seat:** terra. **Depends on:** none (post-graph-default and post-graph-sole already landed).

## Risk tier and checks

Tier 2. Focused graph/bloom/slow-time tests through own-tree; `git grep -nE "POST_PROCESS_ROUTE\.(BLOOM|NATIVE)" -- src` returns nothing; one Foundry world-still opened and looked at.

## Done when

- No second post route exists in src; the graph is built on the default launch; asteroid work screen and slow-time still draw. Do not tag a commit unless game code changed.
