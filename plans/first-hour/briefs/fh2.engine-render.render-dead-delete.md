# fh2-engine-render-render-dead-delete: Dead render code leaves: submit lanes, old asteroid renderers, trail texture, dead arcs

- **Player gets:** Nothing visible; about 1,600 lines that draw nothing leave the renderer.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Built-but-off rows 10 and 26 (verify each symbol with `git grep` first): `persistentSubmitLanes.js` (dirty ranges tracked, never uploaded; call sites in `renderer.js` about 10890, 13147, 27536-27540, 30854, 30947, 31072, 31084, 31312, 31608-31612); `asteroidRenderer2d.js` 295-712; `asteroidRenderer3d.js` 5947-6116 and 3220; `trailTexture.js` 90-299; `masslineReleaseArc.js` 159-408; `foundryVisualReservePlan.js` 128; the old `__sfRfx` arms (`instanceChunkSubmitPolicy.js` 213, `partsLibrary.js` 18666/18810/12727, `renderer.js` 30717) and the A/B harness in `partsLibrary.js` 19703-19899.
- Line numbers are a snapshot; find by symbol. The `fh2.look-bodies.dead-body-render-deletes` brief owns other dead body code; do not overlap it.
- Converge queue, wave 4. Whole-file deletes only (deepseek): `renderer.js` is not in this job. The `renderer.js` import lines for these files are removed by `fh2-engine-render-instance-flip-delete-hull-merge`, the last renderer.js writer; verify with `git grep` that each file has no importer before deleting it, and skip any file that still has one.
- **Build:**
1. Delete each block after the grep shows zero callers.
2. Delete tests that import only deleted code.
- **Files:** src/render/persistentSubmitLanes.js, src/ui/asteroid/asteroidRenderer2d.js, src/ui/asteroid/asteroidRenderer3d.js, src/render/trailTexture.js, src/render/masslineReleaseArc.js, src/runtime/foundryVisualReservePlan.js. **Lane:** render
- **Deletes:** Everything above.
- **Done means on:** Nothing to switch.
- **Check:** `node --check` each file; `node --test` on the tests that import them; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-render-instance-flip-delete-hull-merge, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 4

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
