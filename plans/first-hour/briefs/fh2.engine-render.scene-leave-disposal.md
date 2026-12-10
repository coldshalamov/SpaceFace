# fh2-engine-render-scene-leave-disposal: Leaving a room frees everything the room built, and a test enters and leaves it five times

- **Player gets:** Hour three plays like minute three: Swarm round after round, the graphics memory stops creeping up, so long sessions do not slow down or lose the picture on a small GPU.
- **Feel / skill / environment:** Feel: a session that never degrades. Skill: none. Environment: every room is torn down clean when the run ends.
- **Design call:**
  - The leak class is a hand-kept list. `createFoundrySet` (`src/render/arenaSets/foundrySet.js`, `dispose()` at :1754) and `createArenaStageSet` (`arenaStageSet.js`, `dispose()` at :1399) free only what was added to their `resources` list by the code that built it; any geometry, material or texture a builder forgot to register stays on the GPU after `root.removeFromParent()`. The PQ-022 capture already saw about 310 loaded geometries added per corridor cycle while the residency ledger stayed flat (`scripts/lib/gpuResourceCensus.mjs` header): the signature of exactly this.
  - Fix by structure: each set's `dispose()` ends with one shared `disposeSubtree(root, { keep })` that traverses `root` and disposes every geometry, material and texture on it that is not marked shared. Shared (residency-owned) resources already carry markers (`userData.spacefaceShared`, batch keys; the residency registry releases those through `releaseOwner`): `disposeSubtree` skips anything the registry owns and anything flagged shared. `renderer.js` already exports `disposeObjectNode`; build `disposeSubtree` on it in a new `src/render/disposeSubtree.js` (not in renderer.js, which has other writers), and delete each set's private per-resource loops once the traversal covers them.
  - The renderer's two seams that install and drop a set (`_syncFoundrySet` at renderer.js :31810 and `_syncArenaStageSet` at :31885) already call `previous.dispose()`; no change there beyond what the test shows.
  - The test is the contract: `test/scene-leave-disposal.test.mjs` builds the Foundry set and an open-space arena stage set on a real `THREE.Scene` (the pattern of `test/foundry-render-set.test.mjs`, with the same worker stub), then five times: collect every non-shared geometry, material and texture under the root, spy on each `dispose`, call the set's `dispose()`, assert every collected resource was disposed exactly once, `scene.children.length` is back to its start, and the asset residency owner count is back to its start. Assert the five cycles end with the same live-resource count as the first.
- **Build:**
1. `src/render/disposeSubtree.js` and unit coverage inside the test.
2. Foundry set and arena stage set `dispose()` call it; delete their private resource loops.
3. `test/scene-leave-disposal.test.mjs` as above. A resource the test finds undisposed is fixed in the set that built it (register it or let the traversal take it); name each in the commit message.
- **Files:** src/render/disposeSubtree.js (new), src/render/arenaSets/foundrySet.js, src/render/arenaSets/arenaStageSet.js, test/scene-leave-disposal.test.mjs (new). **Lane:** render
- **Deletes:** The per-set `resources` disposal loops.
- **Done means on:** Every Swarm run end and every Again.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench
- **Wave:** 2

## Lead correction (12-09, verified at HEAD)

`disposeObjectNode` (`src/render/renderer.js:37934-37954`) disposes geometry+material only — no textures, no keep-set, no dedupe; delegating per-node would miss textures and double-dispose reused resources. So `disposeSubtree` must itself walk the subtree collecting geometries, materials and texture slots, dedupe them, honour the shared-asset keep-set (marker name at HEAD is `spacefaceSharedAsset`), and dispose each exactly once — that is what the spy test asserts. Keep the existing non-resource teardown beside it (foundry tint release; arena lights/movers/sliders/pulsers and `releaseArenaPropResidency`). Do not edit `src/render/renderer.js` (dirty with another agent's work); the new import edge `arenaSets -> disposeSubtree -> renderer.js` cycles, so verify the module loads in the existing foundry test rig, else mirror the shared checks standalone in the new helper. Line numbers in this brief have drifted a few lines at HEAD; functions named are exact.

## Risk tier and checks
Tier 2 (render lifecycle, no look change). `node --test test/scene-leave-disposal.test.mjs test/foundry-render-set.test.mjs test/wsd-swarm-arena-stages-and-bosses.test.mjs test/asset-runtime-disposal.test.mjs test/asset-residency-refcounts.test.mjs`. `check:sim` does not run. One still: `node scripts/engine/world-stills.mjs` for the Foundry stage if the runner names it; open it and confirm the hall still draws (disposal must not touch a live set). One fresh reviewer, one fix round.

## Done when
- Run a Swarm round, die, press Again five times: the hall and its lights look the same every time, and no round starts with a missing floor, door or light (disposal never touches the next round's set).
- Number: non-shared GPU resources alive after leaving the Foundry five times, before (the new test on HEAD) -> equal to after one time (flat).

## Stop rules
- Budget 80 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the real `createFoundrySet` and `createArenaStageSet`), never by setting the field by hand.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
