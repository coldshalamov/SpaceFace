# fh2-engine-render-residency-fold-rest: Every residency/admission module lives in the one residency owner

- **Player gets:** One owner decides what can be drawn at load, in sector enter and in the live frame, so a first fight never shows pop-in from two competing readiness paths (Foundry first frame, Helios arrival, every Swarm round start).
- **Design call:** Continue the fold begun at 307aa672b37 (textureReadiness moved into residencyManager.js). Fold assetResidency, startupGpuResidency, openingGpuAdmission, shadowDepthAdmission, liveGeometryAdmission, latePipelineAdmission and the sector-enter materializer into residencyManager.js (or one module beside it) the same way: move, repoint every caller, delete the old file, one commit per module. Add test/residency-one-owner.test.mjs asserting no second module exports an admission decision. Remove the frame-task lane and the paced/forced wallets once their callers are moved.
- **Files:** src/render/residencyManager.js, src/render/contentManifest.js, src/render/assetResidency.js, src/render/startupGpuResidency.js, src/render/openingGpuAdmission.js, src/render/shadowDepthAdmission.js, src/render/liveGeometryAdmission.js, src/render/latePipelineAdmission.js, test/residency-one-owner.test.mjs. **Lane:** render
- **Deletes:** each folded module file.
- **Budget:** 90 minutes. **Seat:** terra
- **Depends on:** fh2-engine-render-residency-fold
- **Wave:** 2 (performance stage 4)

## Risk tier and checks

Tier 3. Focused tests through the live route, one-owner test, no game boot. Pre-existing red: content-manifest test on manifold_warden/tidal_engine is not yours.

## Done when

- Every named module is gone from src/render and has no importer; one owner exists; the first-hour Foundry and Helios arrival still prepare as before.
