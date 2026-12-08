# fh2-engine-render-residency-fold: One residency owner decides what can be drawn

- **Player gets:** Loads are shorter and bodies stop vanishing for a frame when a detail tier lands.
- **Feel / skill / environment:** Feel: nothing flickers. Skill: none. Environment: none.
- **Design call:**
- Absorbs F3-READINESS (render half), `render-frame.residency-ledgers-collapse`, built-but-off row 2: 18 modules decide "ready to draw". The two owners are `contentManifest.js` and `residencyManager.js`.
- Fold into the Residency Plan: `assetResidency.js`, `startupGpuResidency.js`, `openingGpuAdmission.js`, `shadowDepthAdmission.js`, `liveGeometryAdmission.js`, `latePipelineAdmission.js`, `textureReadiness.js`. Each becomes a step with a deadline class; the module is deleted when its callers move. If the module does load-side work only, it becomes a step function in `residencyManager.js`.
- Late detail keeps the prepared look drawing until the upgrade is ready (`overhaul-engine.late-detail-keeps-prepared`).
- **Build:**
1. Move one module per commit step in the order listed; each caller is re-pointed.
2. Delete the module and its tests.
3. Assert in one test that no module outside `residencyManager.js` and `contentManifest.js` exports a `ready`/`admit` predicate.
- **Files:** src/render/residencyManager.js, src/render/contentManifest.js, src/render/assetResidency.js, src/render/startupGpuResidency.js, src/render/openingGpuAdmission.js, src/render/shadowDepthAdmission.js, src/render/liveGeometryAdmission.js, src/render/latePipelineAdmission.js, src/render/textureReadiness.js, test/residency-one-owner.test.mjs (new). **Lane:** render
- **Deletes:** The seven admission/readiness modules above.
- **Done means on:** The only route.
- **Check:** `node --test test/content-manifest.test.mjs test/residency-one-owner.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-draw-guards-delete
- **Wave:** 2
