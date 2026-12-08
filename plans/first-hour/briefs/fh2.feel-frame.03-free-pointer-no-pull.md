# fh2-feel-frame-03-free-pointer-no-pull: Only a lock frames: the free pointer never drags the camera

- **Player gets:** Sweeping the mouse around the ship to aim no longer nudges the view; the frame moves for your ship and for a lock.
- **Feel / skill / environment:** Feel: steady, the owner who hates a camera that "moves weird sometimes" (R23). Skill: aim is pure hand skill, no camera help to learn around. Environment: nothing in the room bends the shot except what you choose.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "Only a lock frames; the free pointer does not pull the camera. Pointer travel stays as it is." Call: delete the small aim bias (tabletopPolicy AIM_BIAS 0.02, AIM_BIAS_MAX 18 WU) and any other free-pointer term in the chase composition. The telekinesis aim pull ("as now": telekinesisFraming, 1.6x, reach 0.42, 250 ms out, 90 ms back) stays: while the world is held the pointer is the instrument. Velocity lead 18% and threat bias 10% stay.
- **Build:**
  1. The exact caller: resolveAimLead (src/render/tabletopPolicy.js, with AIM_BIAS and AIM_BIAS_MAX near lines 626-674) is called from src/render/camera.js near line 1114 (`resolveAimLead(state.input, p, _aimLeadScratch)` added to framingOut.focusX/Z). Delete the function, both constants, the _aimLeadScratch and that call. Job 08a later confirms by git grep that no AIM_BIAS or resolveAimLead reference remains.
  2. Confirm the telekinesis pointer pull reads telekinesisFraming only; add a test that the free pointer moved 600 px does not change the camera focus, and that the same move during telekinesis aim does.
  3. Update the CX-019 comment table in src/data/cameraFraming.js header so it no longer lists an aim bias.
- **Files:** src/render/tabletopPolicy.js, src/render/camera.js, src/data/cameraFraming.js, test/cx-019-camera-framing.test.mjs. **Lane:** render.
- **Deletes:** AIM_BIAS and AIM_BIAS_MAX and the free-pointer lean.
- **Done means on:** Every flight frame; no setting.
- **Check:** node --test test/cx-019-camera-framing.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 45 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-02-lock-two-point-fit
- **Wave:** 2
