# fh2-feel-frame-19-pointer-ray-core: One cursor-to-world rule, shared by sim and render

- **Player gets:** The telekinesis box and the pointer land exactly where your cursor is, with no pop when the camera moves.
- **Feel / skill / environment:** Feel: the pointer is trustworthy. Skill: precision throws. Environment: not applicable.
- **Design call:** uf.unified-frame R1-4: three copies of the cursor-ray rule exist (core/simLaneMain.js raycastCursor, the reticle, the TK window listener). Call: a pure module src/core/pointerRay.js (no Three.js, no DOM) with screenToGround(ndcX, ndcY, cameraRecord, out) used by simLaneMain raycastCursor. Replays exact: the function must return bit-identical floats to the current rule; add a comparison test against a copy of the old math.
- **Build:**
  1. Extract the math from simLaneMain raycastCursor into src/core/pointerRay.js.
  2. Add test/pointer-ray.test.mjs comparing 1000 random cursor and camera pairs to the old function output (the old math copied inside the test).
  3. Swap the raycastCursor body to call it.
- **Files:** src/core/pointerRay.js, src/core/simLaneMain.js, test/pointer-ray.test.mjs. **Lane:** sim.
- **Deletes:** The inline copy in simLaneMain.
- **Done means on:** Always.
- **Check:** node --test test/pointer-ray.test.mjs; npm run -s check:sim exact; behaviour-lock check.
- **Budget:** 75 minutes. **Seat:** lane.
- **Depends on:** none
- **Wave:** 3
