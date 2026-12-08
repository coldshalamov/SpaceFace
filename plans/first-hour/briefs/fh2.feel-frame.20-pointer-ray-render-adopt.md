# fh2-feel-frame-20-pointer-ray-render-adopt: The pointer and the telekinesis box use the one cursor rule

- **Player gets:** The telekinesis box no longer pops when the camera eases; the pointer stays under your hand during the widening.
- **Feel / skill / environment:** Feel: solid. Skill: precise box drawing in bullet time. Environment: not applicable.
- **Design call:** Render adopts src/core/pointerRay.js (job 19) in targetReticle.js and telekinesisVfx.js; delete both private cursor-to-ndc copies and their window listeners where the input layer already reports the pointer (state.render.pointerWorld); one pointer value per frame.
- **Build:**
  1. Replace the cursor-to-ndc code in targetReticle.js (the comment "same cursor-to-ndc rule the sim lane uses") and telekinesisVfx.js with the shared function.
  2. Delete the private window mousemove listeners if input already supplies the pointer.
- **Files:** src/render/targetReticle.js, src/render/telekinesisVfx.js, test/telekinesis-vfx.test.mjs. **Lane:** render.
- **Deletes:** Two private cursor rule copies and their listeners.
- **Done means on:** Always.
- **Check:** node --test test/reticle-runs-in-every-hold.test.mjs test/telekinesis-vfx.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 60 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-19-pointer-ray-core
- **Wave:** 4
