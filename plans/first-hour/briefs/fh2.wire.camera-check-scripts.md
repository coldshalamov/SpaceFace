# fh2-wire-camera-check-scripts: `npm run check:camera` runs again

- **Player gets:** nothing directly; the camera guard that protects the one framing brain stops failing on a deleted function (catalog row 18 leftover).
- **Finding:** `scripts/check-camera-composition.mjs:3-17` imports `resolveChaseComposition` from `src/render/camera.js`. The fh2-feel-frame-08 jobs deleted that function, so the script throws at import and `package.json` `check:camera` (line 187) is red from its first command.
- **Design call:** The chase composition no longer exists; the one framing brain is `src/render/cameraFraming.js`. Delete every assertion in the script that calls `resolveChaseComposition` (the `threat` block near line 57 and anything built on it). Keep the zoom, speed-zoom, safe-rect and recenter assertions that import still-live exports. If a kept import is also gone, delete that assertion too. Do not re-add the function.
- **Also:** `scripts/check-m1-tether-mass-grounding.mjs:271` builds its tether with `spring: { mode: 'legacy_rope' }`. Row 17 made the live spring the only one: change the fixture to the default spring (drop the `spring` field) and keep the assertions.
- **Files:** `scripts/check-camera-composition.mjs`, `scripts/check-m1-tether-mass-grounding.mjs`. **Lane:** render
- **Done means on:** `npm run -s check:camera` and `npm run -s check:m1:tether-mass` exit 0.
- **Check:** those two commands plus `node --check` on both files. Tier 1, no review.
- **Budget:** 30 minutes. **Seat:** lane
