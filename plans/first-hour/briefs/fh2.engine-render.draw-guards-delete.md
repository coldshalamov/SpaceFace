# Keep admitted ships visible across device changes

`fh2-engine-render-draw-guards-delete` · Risk 3

- **Files:** src/render/renderer.js, src/render/residencyManager.js, src/render/openingAdmission.js, src/render/pipelineReadiness.js, src/render/programCanon.js, test/lean-passes-proof.test.mjs, test/lean-passes-residency.test.mjs. **Lane:** render

Give settled flight the raw Three draw path. A ship leaving the scene, or a mount removed before the next picture, does not invalidate the other ships. Listen to the scene's actual child events, including attach, and drain each mounted root once. A device, scene, target or unobserved roster change requires a fresh pass.

`src/render/pipelineReadiness.js` owns one pending material set per renderer binding. A late completion may clear only its own set. The opening and exact-target gates in `residencyManager.js` still cover cold variants, pending detached payloads and restoration. A dedicated arena hull requires its own package. Never let the generic roster stand in for the arena model.

Run `node --test test/bloom-unready-draw-guard.test.mjs test/lean-passes-residency.test.mjs test/scene-pipeline-readiness-batch.test.mjs test/opening-loading-admission.test.mjs`. Verify the old completion cannot suppress or clear the replacement, the same ship draws after rebind, and a removal incurs no world walk. Preserve the transition path for cold texture fallback, unsafe uploads and material swaps until publication covers them.
