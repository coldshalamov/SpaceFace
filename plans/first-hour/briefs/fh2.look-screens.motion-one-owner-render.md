# fh2-look-screens-motion-one-owner-render: One motion-reduced reader for the render code

- **Player gets:** Choosing Motion Full gives full camera shake, boost zoom and release cues everywhere, and Reduce gives reduced everywhere, with no copy that can disagree.
- **Feel / skill / environment:** Feel: the setting means what it says. Skill: none. Environment: none.
- **Design call:** Three identical private copies read the same settings: `isMotionReduced` in `src/render/camera.js` (line 415), `chaseLaneMotionReduced` in `src/render/tabletopPolicy.js` (line 1533) and `masslineReleaseMotionReduced` in `src/render/vfx.js` (line 18578); each returns `video.motionReduce || accessibility.motionPreference === "reduce"`. The one reader is `motionReducedFromSettings(settings)` exported from `src/render/vfxAccessibility.js`. The three copies are deleted and callers import it. No OS media query is added (the only allowed read is `src/ui/accessibility.js`, which already defaults Motion to Full per the owner ruling of 2026-09-20). The UI side is already done and enforced by `test/motion-setting-is-the-one-owner.test.mjs`; the old UI brief is deleted.
- **Build:**
1. Add `motionReducedFromSettings` to `vfxAccessibility.js` (the expression above).
2. Replace the three local helpers with calls to it.
3. Add a case to `test/motion-setting-is-the-one-owner.test.mjs`: a source scan that fails if `motionPreference === 'reduce'` appears in `src/render` outside `vfxAccessibility.js`.
- **Files:** `src/render/vfxAccessibility.js`, `src/render/camera.js`, `src/render/tabletopPolicy.js`, `src/render/vfx.js`, `test/motion-setting-is-the-one-owner.test.mjs`. **Lane:** render
- **Deletes:** The three private copies.
- **Done means on:** Always on in every flight.
- **Check:** `node --test test/motion-setting-is-the-one-owner.test.mjs`; `npm run -s check:sim` (render only, must not move).
- **Budget:** 25 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
