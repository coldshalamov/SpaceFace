# fh2-feel-frame-01-presented-pose-camera: Ship and target are framed from the same instant

- **Player gets:** When you lock a Wasp and fly hard, the ship and the target stay put inside the frame: no slip, no one-frame lag between the two, no pull toward a body that has already died.
- **Feel / skill / environment:** Feel: the frame is a held shot, never a swimming one. Skill: a pilot who flies tight orbits around a lock sees a steady frame and can judge the next move. Environment: the camera and the sigil agree on where hulls are, so a rock thrown past the lock reads where it really is.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "One camera owner." Today camera framing reads the raw sim position (sim tick N) while ships and the sigil draw at the presented pose (between ticks); the two points of the frame come from different instants. Call: the camera reads ship, selection and Line end through presentedXZ() in src/render/frameView.js (uf.unified-frame step R1-3) and nothing else. A lock whose body is gone (dead, cloaked, despawned) releases the camera pull on that same frame, using the same drop rule the sigil uses (resolveSelectionSigil), so the camera never frames an empty spot.
- **Build:**
  1. In src/render/camera.js replace every raw sim position read of the player, state.player.targetId body and the Line target (in the framing subject block and the lock block) with presentedXZ(state, subject, out) using scratch objects; no per-frame allocation.
  2. In src/render/cameraFraming.js make the selection and Line subject resolvers accept already-presented x/z (they receive floats, they do not read entities), so the one resolver in camera.js is the only reader.
  3. Drop the pull on the same frame the sigil drops (death, cloak, despawn): share one predicate exported from selectionSigil.js (resolveSelectionSigil visible flag).
  4. Add test/camera-frame-view.test.mjs: a fixed ship and target with the sim position ahead of the presented pose; assert the framing subject equals the presented pose, and a dead target releases the pull the same frame.
- **Files:** src/render/camera.js, src/render/cameraFraming.js, src/render/selectionSigil.js, src/render/frameView.js, test/camera-frame-view.test.mjs. **Lane:** render.
- **Deletes:** The raw-position subject reads in camera.js for ship, selection and Line end (one reader remains: frameView).
- **Done means on:** Every flight frame with a lock; no setting, no flag.
- **Check:** node --test test/camera-frame-view.test.mjs test/cx-019-camera-framing.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 80 minutes. **Seat:** render lane.
- **Depends on:** none
- **Wave:** 1
