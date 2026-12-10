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
- **Depends on:** fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-perf-frame-bench
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Also absorbs the deletion half of the retired frame-budget-one-ledger: delete the frame-task lane, paced and forced wallets and the dead replyApplySpentMs read (renderer.js:34038). Add the sector-enter deferred materializer drain (core/sectorEnterDefer.js) to the folded inventory.
- **Depends on:** fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-perf-frame-bench

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700`
- Before number (source): prepareFrame p50 and p99, once.
- Target: No regression; wallets and lane gone.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
