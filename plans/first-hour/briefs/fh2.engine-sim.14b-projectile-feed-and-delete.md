# Publish the bolt stream straight from the flight store

`fh2-engine-sim-14b` · Risk 3 · 80 minutes · Player value 5/5

## Build

Fill the committed projectile group directly from live store rows. Include generation, previous position and style in the same publication as hull poses. Read other projectile kinds from their current owner. Remove duplicate plain-bolt gathering now. Do not delete gameplay identities in this step.

**Files:** `src/runtime/projectileDrawFrames.js`, `src/core/renderTable.js`, `src/core/projectileStore.js`, `src/runtime/combatDrawPacket.js`, `test/projectile-draw-store.test.mjs` **Lane:** sim

**Depends on:** fh2-engine-sim-14, fh2-engine-render-worker-single-publish

## Done in play

Publish a mixed volley with a missile and a banked shot. Draw each once and copy zero per-bolt objects. Interpolation must not span recycled generations.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Publish the bolt stream straight from the flight store · `node --test test/projectile-draw-store.test.mjs`
