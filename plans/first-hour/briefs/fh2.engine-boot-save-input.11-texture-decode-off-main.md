# fh2-engine-boot-save-input-11-texture-decode-off-main: Pictures are decoded in parallel off the main thread and uploaded in slices behind the loading card

- **Player gets:** The loading card moves smoothly and finishes sooner; the first flight has no texture hitch.
- **Feel / skill / environment:** Feel: smooth load, smooth first flight. Skill: none. Environment: none.
- **Design call:**
- Call 4: assets decoded and uploaded behind a playable first frame, never on the critical path of every launch. The handles are `authoredGpuAdmission` plus `openingGpuResidency` (`loadSession.js`).
- Design call: every opening image decodes through `createImageBitmap(blob, {premultiplyAlpha:'none', colorSpaceConversion:'none'})` (the pattern already in `canvasTextureStore.js` 186), all requests started together, results uploaded in slices bounded by the one frame budget (`fh2-engine-render-frame-budget-one-ledger`) during load; nothing decodes after the veil lifts. Bitmaps close the moment their texture uploads.
- Builder reads `decodeRunwayPick.js`, `imageSourceDedupe.js` and `textureBank.js` first and keeps the best of the existing decode paths, moving callers onto it and deleting the rest in this change (one system, never two).
- **Build:**
1. One `decodeOpeningImages(list)` in the texture bank: parallel decode, budgeted upload, `sf:boot:content-decoded` mark.
2. Move the opening admission callers to it; delete the superseded decode helpers it replaces.
3. Test: with stubbed `createImageBitmap`, all decodes start before the first completes, uploads never exceed the slice budget, every bitmap is closed.
- **Files:** src/render/textureBank.js, src/render/decodeRunwayPick.js, src/render/imageSourceDedupe.js, src/render/canvasTextureStore.js, src/render/pipelineReadiness.js, test/opening-decode-parallel.test.mjs (new). **Lane:** render
- **Deletes:** The older serial decode paths this one replaces.
- **Done means on:** Every launch.
- **Check:** `node --test test/opening-decode-parallel.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-perf-prepare-spine, fh2-look-world-texture-sharpness, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 3

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
