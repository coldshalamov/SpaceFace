# VFX recipes

`src/render/vfx.js` shares one particle pool with force effects. `gpuParticlePool.js`
reserves the projection from `_coverFactor` once in `_write`. Changing it in between
can miscount screen coverage.

`spawnPuff` and the sheetless fallback in `_integrateSprites` share `PuffOrder`
and hull opacity. For differences, try `test/lean-effects-pool.test.mjs` and
`test/vfx-instanced-sprite-pool.test.mjs`.

`runtime/eventGeometry.js` and `runtime/eventMaterial.glsl.js` give explosions and
swept surfaces their volume. `runtime/forceRecipe.js` describes deployed fields.
These recipes stay deterministic. Cosmetic randomness lives in the shared pool.
Effects that survive saves use simulation events.
