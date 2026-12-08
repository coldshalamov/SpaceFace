# fh2-feel-frame-08-delete-chase-composition: One camera brain: the old chase composition is deleted (part a: the code)

- **Player gets:** Nothing visible changes except that the camera never fights itself again (R23).
- **Feel / skill / environment:** Feel: the camera that "moved weird sometimes" stops doing it. Skill: none new. Environment: no second system nudges the view.
- **Design call:** Built-but-off row 18: after 06 and 07 nothing reads resolveChaseComposition. Delete it (tabletopPolicy.js 1065-1413, about 430 lines) and the _legacyBias code in camera.js. Job 09 runs first and has already removed the Gyre Snare branch (the camera.js call near line 1284 and the gyreActiveNow guard near line 1143), so the last callers left are camera.js line 1143's ordinary branch and the director-lane call in tabletopPolicy.js near line 1686: move both onto cameraFraming. This job touches test files only where one fails to import a deleted name (remove the import, keep the case, mark the failing assertion for 08b); the full rewrite of the seven tests is job 08b. Confirm by git grep that no AIM_BIAS, resolveAimLead or resolveChaseComposition reference remains.
- **Build:**
  1. git grep resolveChaseComposition and _legacyBias: move any remaining caller onto cameraFraming.
  2. Delete both and their exports; delete the cameraDirector private selection read.
  3. Fix only import failures in the seven tests (08b rewrites them).
  4. Update jobs-v2 note: F-CAMERA and gameplay.camera-rig are done by this chain.
- **Files:** src/render/tabletopPolicy.js, src/render/camera.js, src/render/cameraDirector.js, plus the seven test files named in 08b (import fixes only). **Lane:** render.
- **Deletes:** resolveChaseComposition (about 430 lines), _legacyBias, the director private selection read.
- **Done means on:** The ordinary camera route; the old path no longer exists.
- **Check:** node --check on the three edited src files, node --test test/cx-019-camera-framing.test.mjs test/no-new-off-switches.test.mjs through own-tree, and a git grep showing zero references. Render-only, so no sim replay can move.
- **Budget:** 90 minutes. **Seat:** zcode.
- **Depends on:** fh2-feel-frame-07-group-fit-into-framing, fh2-feel-frame-09-delete-gyre-camera-branch
- **Wave:** 3
