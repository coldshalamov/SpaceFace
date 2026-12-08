# fh2-feel-frame-06-flyby-focus-into-framing: Flyby focus is one more subject of the one framing

- **Player gets:** Lesson and objective fly-bys (the blue pointer) still glide the camera to the thing being pointed at, with the same springs as everything else.
- **Feel / skill / environment:** Feel: a guided look without a second camera brain. Skill: new players are shown, then handed the shot back. Environment: the lesson points at a body and the frame carries both it and the ship.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "One camera owner." Built-but-off row 18: move flyby focus out of resolveChaseComposition into src/render/cameraFraming.js as a subject kind the framing already understands (same fit as a lock, its own settle 0.45 s, return 0.6 s). It never runs while the player holds a lock or the Line (the player wins).
- **Build:**
  1. Locate the flyby focus lease in src/render/camera.js and tabletopPolicy.js (resolveChaseComposition callers) and port it as a framing subject.
  2. Subject priority in one resolver: Line, telekinesis, lock, flyby, none.
  3. Port the flyby cases of the tests that cite resolveChaseComposition (dense-scene-camera-legibility, camera-focus-separation).
- **Files:** src/render/cameraFraming.js, src/render/camera.js, src/render/tabletopPolicy.js, test/camera-focus-separation.test.mjs. **Lane:** render.
- **Deletes:** The flyby branch inside resolveChaseComposition.
- **Done means on:** The training and objective fly-bys on the ordinary route.
- **Check:** node --test test/camera-focus-separation.test.mjs test/dense-scene-camera-legibility.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 70 minutes. **Seat:** lane lane.
- **Depends on:** fh2-feel-frame-03-free-pointer-no-pull, fh2-converge-photo-mode-way-in
- **Wave:** 3
