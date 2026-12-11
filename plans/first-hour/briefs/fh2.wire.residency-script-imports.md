# fh2-wire-residency-script-imports: Scripts stop importing the deleted assetResidency module

- **Player gets:** Nothing directly; keeps `npm run check:render-package-plan` and the memory and corridor probes working after the residency fold. `1be277ee02e` folded src/render/assetResidency.js into residencyManager.js and deleted it, but three scripts still import it.
- **Evidence:** scripts/check-render-package-instance-plan.mjs:26 (`import { createAssetResidencyRegistry } from '../src/render/assetResidency.js'`, wired to package.json `check:render-package-plan`), scripts/lib/pq022CorridorH3Route.mjs:563 and scripts/probe-memory-census.mjs:490 (dynamic `import('/src/render/assetResidency.js')`). `createAssetResidencyRegistry` now lives at src/render/residencyManager.js:4724. scripts/engine/inventory.mjs and scripts/engine/ratchets.json also still name the deleted fold-rest modules (assetResidency, startupGpuResidency, openingGpuAdmission, shadowDepthAdmission, liveGeometryAdmission, latePipelineAdmission, textureReadiness).
- **Design call:** Point the three imports at residencyManager.js (same exported names; `getAssetResidency` too). Update inventory.mjs and ratchets.json so they list residencyManager.js as the one owner and drop the deleted file names. Run `npm run check:render-package-plan` once through own-tree to prove it loads.
- **Files:** scripts/check-render-package-instance-plan.mjs, scripts/lib/pq022CorridorH3Route.mjs, scripts/probe-memory-census.mjs, scripts/engine/inventory.mjs, scripts/engine/ratchets.json
- **Lane:** render. **Budget:** 30 minutes. **Seat:** ember. **Depends on:** none.

## Risk tier and checks

Tier 1. `node --check` on each script, the plan check runs.

## Done when

- `git grep -nE "assetResidency\.js|startupGpuResidency\.js|openingGpuAdmission\.js|liveGeometryAdmission\.js|latePipelineAdmission\.js|shadowDepthAdmission\.js" -- scripts` returns nothing.
