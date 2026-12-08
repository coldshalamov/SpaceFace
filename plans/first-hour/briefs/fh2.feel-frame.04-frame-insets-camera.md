# fh2-feel-frame-04-frame-insets-camera: The frame leaves room for the HUD: a locked target never hides under a label

- **Player gets:** A locked Shift-Tab rock no longer sits half under the bottom panels or a corner label; the shot is fitted to the open part of the screen.
- **Feel / skill / environment:** Feel: composed, like a framed shot with a lower third. Skill: the player reads the target and the weapon readout at once. Environment: bottom-third HUD stays and the world sits above it.
- **Design call:** Dossier 01 weak items 1 and the bottom-third HUD collision. Call: the fit's safe frame (safeNdc 0.82) becomes a rectangle inset by a published record: {top, bottom, left, right} in NDC, default bottom 0.14, others 0. The camera never touches the DOM: src/render/frameInsets.js is a tiny module (setFrameInsets, getFrameInsets) the HUD side writes (job fh2-feel-frame-05-frame-insets-publish). requiredLineSwingZoom takes the inset rectangle in place of the symmetric safeNdc; the player-central-70% law is unchanged.
- **Build:**
  1. Create src/render/frameInsets.js, COMPLETE in this job: module-level record, no allocation, frozen default {top 0, bottom 0.14, left 0, right 0}; setFrameInsets(rec) clamps each side to 0.30 and left+right together to 0.45 (the phone deck holds a stick at one bottom corner and a wheel at the other, so the sum matters); getFrameInsets(). Job 05 only imports setFrameInsets; it never edits this file.
  2. Extend requiredLineSwingZoom and the lock fit in src/render/cameraFraming.js to take the inset rectangle (asymmetric safe frame) and project both hull ends against it.
  3. Tests: with bottom 0.14 the fitted target never projects below the inset line; zero insets reproduce the 02 result exactly.
- **Files:** src/render/frameInsets.js (new), src/render/cameraFraming.js, test/cx-019-camera-framing.test.mjs. **Lane:** render.
- **Deletes:** The symmetric-only safeNdc assumption in the fit.
- **Done means on:** Every locked frame, default insets applied.
- **Check:** node --test test/cx-019-camera-framing.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 60 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-02-lock-two-point-fit
- **Wave:** 2
