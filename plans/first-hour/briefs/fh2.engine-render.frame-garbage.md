# fh2-engine-render-frame-garbage: The render frame stops allocating

- **Player gets:** Garbage-collection pauses in fights get rarer, so frames stay level.
- **Feel / skill / environment:** Feel: no random hitch mid-fight. Skill: none. Environment: none.
- **Design call:**
- Absorbs `ovh.frame-garbage` and waste 22: per-frame allocation in the main thread: entity view scratch objects, closures created inside `renderer.js`'s frame path, `{}`/`[]` literals and `Object.keys` on storms. Every fixed site becomes a module-level scratch or a preallocated array. Fix by architecture (data layout), not by throttling.
- Procedure that is a build, not a hunt: `git grep -n -E "=> \\{|\\{ x:|new THREE\\.(Vector|Color|Quaternion|Matrix)" -- src/render/renderer.js` inside the functions named by `renderUpdatePhase.js` as per-frame; list in the commit message; fix each.
- Render-side garbage only; the sim-side allocation list and `renderUpdatePhase.js` belong to `fh2-engine-render-sim-garbage` (sim lane). Runs on the render lane after `fh2-engine-render-readers-camera-vfx-move` so the lane writes renderer.js one job at a time.
- **Build:**
1. Fix the frame path of `renderer.js` and `vfx.js` (`perf-r2-r3-quiet-latch-rollout`: storm read `Object.keys`).
2. Add `test/frame-garbage.test.mjs`: runs a synthetic 600-frame render update through the mock renderer and fails if the heap grows more than a bound.
- **Files:** src/render/renderer.js, src/render/vfx.js, src/render/presentationQueries.js, test/frame-garbage.test.mjs (new). **Lane:** render
- **Deletes:** The per-frame closures and literals.
- **Done means on:** Always.
- **Check:** `node --test test/frame-garbage.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-readers-camera-vfx-move
- **Wave:** 1
