# fh2-feel-frame-07-group-fit-into-framing: The group fit lives in the one framing

- **Player gets:** When a pack closes in, the view widens to keep you and the pack in frame, exactly as before, driven by one system.
- **Feel / skill / environment:** Feel: calm, predictable widening (extentZoom, +/-15% band). Skill: reading the pack at the edge. Environment: huge structures and packs stay visible.
- **Design call:** Built-but-off row 18: the group-fit and fight-extent logic that resolveChaseComposition still runs every frame moves into cameraFraming.js as part of extentZoom (already the data owner: triggerViewFraction 0.80, band 0.15). One caller, no second composition pass.
- **Build:**
  1. Port group fit math from tabletopPolicy.resolveChaseComposition into src/render/cameraFraming.js step functions; reuse threat bias inputs.
  2. Keep outputs identical to within a pixel on the existing dense-scene tests; list any rewritten expectation in the commit message.
- **Files:** src/render/cameraFraming.js, src/render/tabletopPolicy.js, src/render/camera.js, test/dense-scene-camera-legibility.test.mjs. **Lane:** render.
- **Deletes:** Group fit code inside resolveChaseComposition.
- **Done means on:** Every fight frame on the ordinary route.
- **Check:** node --test test/dense-scene-camera-legibility.test.mjs test/cx-019-camera-framing.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 70 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-06-flyby-focus-into-framing
- **Wave:** 3
