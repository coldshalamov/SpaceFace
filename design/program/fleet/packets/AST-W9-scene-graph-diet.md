# AST-W9-scene-graph-diet · BUILD: steady Adventure flight walks only what moved; the render side fits in 8 ms of main thread

Budget: 210 minutes
Changes: src/render/renderer.js, src/render/staticChildMatrices.js, src/render/residencyManager.js, src/render/compilePresentSlice.js,
src/render/visualCullRadius.js, the scene-root/placement modules renderer.js uses to parent world objects, and the SpaceFace hunks in
vendor/three.module.js.
Not yours: src/render/vfx.js and src/render/vfx/** (effects), src/ui/** (HUD, minimap), src/core/simLaneMain.js, src/main.js.
Number: in a fresh profile of Adventure flight near Helios (owner's save), drawPreparedFrame + prepareFrame + updatePresentedSceneMatrices
+ the tryPresentedCall tail services fall from ~690 ms of main-thread work per second (profiler) to under 350, and the frame rate in that
scene, measured without the profiler, rises from ~26-31 fps to 60 with p50 at 16.7 ms.

You are GPT-6.3 Astra. You built AST-W7 (48-program table) and AST-W8 (raw draws after the opening, folded material blocks, rigid
assemblies, sleeping residency). Read your W8 receipt first:
.devshots/fleet/runs/AST-W8-render-frame-diet.astra.2026-12-13T23-19-18/RECEIPT.md

The player problem, plainly: the owner's laptop is an Intel Core Ultra 7 155U with integrated graphics, a 1920x1080 display at 59 Hz.
Swarm now runs near 60 fps there. Adventure runs at 26-31 fps: half its frames take 33.3 ms, because the main thread's work per frame
is just over 16.7 ms and every frame misses vsync. It is not the GPU: the same scene in an 800x450 window (a quarter of the pixels)
is only ~20% faster. A few ms of main-thread work per frame is the difference between 30 and 60. The HUD and effects jobs just cut
their share (HUD ~5.5 -> 3.0 ms/frame, effects ~3.6 -> 3.3); the render side is now the bulk.

Today's profile of the readable player build (Continue near Helios, 21 fps under the profiler; per-frame cost = row / 21):
.devshots/accept-1213/prof-adv-1213b/main.cpuprofile (analyse with node .devshots/accept-1213/kids.cjs <profile> '<function regex>'
and incl.cjs; how to build and re-measure: .devshots/accept-1213/PROFILING.md; the bundle build now fits in memory, 4.5 GB).
Rows (ms of main thread per second):
- drawPreparedFrame 345: WebGLRenderer.render 262 > renderScene 157 (renderObjects 157 > renderBufferDirect 132 > setProgram 112,
  upload 38) and projectObject 89; updatePresentedSceneMatrices 68 (updatePresentedObjectMatrices 68, Object3D.updateMatrixWorld 65
  self 61); intersectsObject 15; entityVisualCullRadius 9.7 self.
- prepareFrame 135: _posePresentedCamera 77.5 (syncEntityViews 52.8 > syncEntityViewsSteps 49.6; applyPoseFeedToFacade 17.9),
  _prepareWorldLighting 18.9, _prepareInstanceFeed 16.9, _bindPresentedRows 12.1.
- tryPresentedCall (tail services) 108: tailResidencyService 33.5 (serviceRenderMeshResidency 32.9), tailCameraFollow,
  tailAuthoredInstances, tailActivityFrame, tailNocturne.
- the background drain (createBackgroundDrainDispatcher) 43.
The Swarm scene reported "sceneObjects":1485 to 1777 at reveal; Adventure near Helios is larger. three's projectObject and
updateMatrixWorld visit every one of them every frame.

Design call (director):
1. Static world objects are not walked per frame. Station modules, props, berths, lamps, rocks that are not bound to anything and not
   moving have matrixAutoUpdate = false and matrixWorldAutoUpdate = false; their world matrix is computed once when placed or when
   their placement changes (an event, not a per-frame check). updatePresentedSceneMatrices walks a dirty list of what moved this
   frame (entities whose pose changed in this snapshot, the camera rig, effects that animate), never the whole scene.
2. The static world is culled by a coarse spatial grid, not by three's per-object frustum test: static objects live under one Group
   per grid cell; each frame the cells outside the camera's view (plus a margin) get visible = false, so projectObject never
   descends into them. Dynamic entities keep three's per-object test.
3. syncEntityViews touches only entities whose snapshot row changed since the last presented frame (pose, state, visibility); an
   entity at rest costs nothing. The contact horizon and cull radius are computed when an entity's kind or size changes, not per frame.
4. The tail services run on events or a small fixed budget per frame (residency only when the camera crosses a cell or a mount is
   owed; the authored-instance and activity frames only for rows that changed). Your W8 "sleeping residency" is the model.
5. Draw submission keeps your W8 sort and material blocks; where many static meshes share a program and material, put them in one
   BatchedMesh or instanced draw per cell so renderObjects handles tens, not hundreds, of draws in steady flight.
Keep the picture identical: before/after world-stills of the Helios harbour, Foundry round 1 and Cryo start must keep their population
digests, with draw calls and triangles reported. No pop-in: an object entering view appears on the same frame it would today (the
cell margin must cover one frame of the fastest camera move). Saves and the simulation are untouched (render side only).

Checks: node --check on every edited file; the focused tests for each structure through its live producer (a moved entity is
re-matrixed, a still one is not; a cell outside view is not walked; an object entering view is drawn on its first frame);
npm run -s check:sim:quick through game-lock + own-tree; world-stills before/after opened and looked at; ONE profile per mode
(Continue and Swarm) on a readable slim export of your committed HEAD per PROFILING.md, with the rows above before -> after, and
the frame stats without the profiler from: node scripts/fleet/game-lock.mjs run -- node .devshots/accept-1213/accept.mjs
--root=<export>/build/web --mode=continue --save=.devshots/save-audit/copy --fight=20 (its hitch line: meanFps, p50, p95).
Boots only inside game-lock, one at a time. Delete export folders when done (disk is tight).

Commit as you go: git commit -m "<what the player gets> [fh2:x-scene-graph-diet]" -- <paths>. In renderer.js other agents may have
uncommitted hunks: run bash scripts/fleet/own-commit.sh begin --as=ast-w9 <paths> before your first edit and commit with
bash scripts/fleet/own-commit.sh commit --as=ast-w9 "<msg>" <paths>.

Receipt (RECEIPT.md in your run folder): what the player now gets; files changed; checks and their output; the profile table before
-> after; the accept.mjs frame line before -> after; what is left.
