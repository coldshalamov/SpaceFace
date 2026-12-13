# AST-W8-render-frame-diet · BUILD: the render side of one flight frame costs under 10 ms of main thread, not ~30

Budget: 210 minutes
Changes: src/render/renderer.js, src/render/pipelineReadiness.js, src/render/openingSubmissionPlan.js, src/render/compilePresentSlice.js,
src/render/staticChildMatrices.js, src/render/residencyManager.js, src/render/programTable.js and the SpaceFace hunks in vendor/three.module.js.
Not yours (other jobs are in them right now): src/render/vfx.js, src/ui/** (markerCanvas, minimap, hud).
Number: in the director's Continue profile (Adventure flight near Helios), the render rows listed below fall from ~600 ms of main-thread
work per second to under 250, and the frame rate in that scene rises from 26 fps; measured by the same profiler on a readable player build.

You are GPT-6.3 Astra. You built AST-W7 today (48-program table, one context gate). Read your receipt first:
.devshots/fleet/runs/AST-W7-one-program-table.astra.2026-12-13T20-53-24/RECEIPT.md
A follow-up job fixed one of its programs on the owner's GPU (commit ca404fc64e4 and any later [fix:folded-program-tbn] commits): read them.

The player problem, plainly: the owner says the game hitches and is choppy. Your W7 work removed every shader compile and link after the
veil (the director's acceptance on 4964d39ace counts zero). What is left is a steady frame cost: the director profiled the player build
(readable names) for 14 s of Adventure flight from a copy of the owner's save. Result: 26 fps, main thread 99.5% busy, ~1,046 ms of
main-thread work per second, about 40 ms per frame. Full table: .devshots/accept-1213/prof-continue/breakdown.txt. How to re-measure:
.devshots/accept-1213/PROFILING.md. The render rows (ms of main thread per second):

- drawPreparedFrame 371.6: WebGLRenderer.render 285.6 > renderObjects 187.3 > renderBufferDirect 142.4 > setProgram 108.4
  (WebGLUniforms upload 44.2, setProgram self 15.5, refreshMaterialUniforms 15.0, getProgram 13.7, uploadObjectMatrices 7.4,
  arraysEqual 5.6); projectObject 82.9; Object3D.updateMatrixWorld 71; intersectsObject 16.2.
- A wrapper around every draw (bundle wave-8-8 line 708) costs 44 ms/s by itself: collectResourceIdentitySets 23.5 (self),
  publishSceneOwners 8.1, wrapper self 12.6. That is opening-census bookkeeping (src/render/openingSubmissionPlan.js) still
  running on every draw of steady flight.
- prepareFrame 119.6: _posePresentedCamera 70.1 (syncEntityViews 46.7, of which collectContactHorizonIds 10.7;
  tryPresentedCall 22.7), _prepareWorldLighting 15.1, _prepareInstanceFeed 14.9, _bindPresentedRows 10.7.
- updatePresentedSceneMatrices / updatePresentedObjectMatrices 72.
- background drain tasks through tryPresentedCall 107 in total: tailResidencyService 36.7, tailCameraFollow 15.6,
  tailAuthoredInstances 13.4, tailActivityFrame 12.7, tailNocturne 9.1, tailShipPitch 7.1, tailBackdrop 5.0.

Design call (director):
1. Steady flight draws through the raw path. Census, identity collection, owner publishing and readiness proofs are load-time and
   mount-time work. After the opening, renderBufferDirect is three's own function (or one thin guard that costs a branch), and
   nothing collects resource identities per draw. Delete the per-draw bookkeeping that only served the opening receipt once the
   opening is past, keep what a mount needs, and move it to the mount.
2. Uniform upload does what a current engine does: per-material uniform state is uploaded only when it changed since that
   material last bound that program (a version stamp per material, checked once, instead of walking every uniform and comparing
   arrays). If the folded families carry many per-material switches, put them in a uniform block (UBO) per material so one bind
   replaces dozens of uniform calls. Draws are sorted to keep program and material changes rare.
3. The scene graph stops recomputing what did not move: static subtrees (station parts, set dressing, authored children) have
   matrixAutoUpdate and matrixWorldAutoUpdate off and are recomputed only when their root moves; per-frame matrix work touches
   only dirty roots; frustum culling tests one bounding sphere per root (or per instanced batch), not every child mesh.
   Where many copies of one mesh draw separately, they draw as one InstancedMesh or BatchedMesh (the instance layer in
   design/program/engine/TARGET.md).
4. The tail services run at the rate their result changes: residency service a few times a second and on events (a mount, a
   sector change, a camera jump), camera follow and ship pitch once per frame at most and only when the camera moved, the
   others on change. No service runs a full scan every frame.
5. Do not bring back pop-in. Since your c58638d0bc6 a material first mounted after the veil links inside the frame that first
   draws it (two reviewers confirmed: lazily built effects such as the Gyre Snare rings, roots mounted in flight and drawn before
   their admission touch lands). The codebase records in-frame links of 771 ms and 2,057 ms on this route. Close it the way a
   shipping engine does: such content is compiled before it can be drawn (warm it with its owner's load, or compile it with
   KHR_parallel_shader_compile and skip only that draw until the program reports ready, which costs one frame of absence, never
   a stall). Count it with the hitch ring's post-reveal program counters.

Keep: the frame must look the same (world-stills before/after of Foundry round 1, Helios harbour, Cryo start), saves and simulation are
untouched (presentation only; check:sim:quick must stay deterministic), every replay exact.

Checks:
- node --check on edited files; the focused tests of the files you change; npm run -s check:sim:quick.
- world-stills before/after, opened and looked at.
- ONE readable-build profile per PROFILING.md at the end (Continue mode), plus one Swarm profile (--mode=swarm). Report the rows above
  before and after, and fps.
- Builds and boots only inside game-lock, never two at once. Delete your export folder when done (disk is tight).

Commit as you go, by path, with [fh2:x-render-frame-diet] in each message. At the budget, commit what is green and wired in, and write
RECEIPT.md with the numbers.

Also (from the tbn fix's review, ca404fc64e4): the declared table was hand-patched, not re-baked, and the census now waits for the rock
textures. Re-run `node scripts/engine/world-stills.mjs programs --bake` once your changes are in, check the round 1 geology rock and optic
stone cell programs land in the table, and keep the count at or under 48 (fold further if the bake exceeds it). The fallback in
prepareOrFallBack treats a link timeout as a failure and never deletes the abandoned GL program: delete it when it is abandoned.
Swarm after the tbn fix measured 44 fps mean (p95 67 ms) and Continue 25 fps (p95 83 ms) on the director's acceptance; profile both.
