# Retire plain bolt entity shells after the last reader moves

`fh2-engine-sim-13` · Risk 3 · 90 minutes · Player value 5/5

## Build

Add a direct row allocation at plain gun fire using the existing capacity and generation counter. Remove the plain shell at spawn, expiry and collision together. Preserve stable order, the authored shot cap and full attack payload. Missiles, mines, homing and ropeable objects remain bodies. No invented damage merging between unrelated volleys.

**Files:** `src/systems/weapons.js`, `src/systems/combat.js`, `src/core/projectileStore.js`, `src/core/projectileFlight.js`, `src/core/physics.js`, `src/combat/projectileFlight.js`, `src/combat/attackPropagation.js`, `src/runtime/projectileDrawFrames.js`, `test/projectile-spawn-rows.test.mjs` **Lane:** sim

**Depends on:** fh2-engine-sim-14b, fh2-engine-sim-14c

## Done in play

Fire a capped wall of ranked bolts, then a guided missile. Zero plain entity births or frees. The missile still homes, the wall still banks and a returned shot still has its owner.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Retire plain bolt entity shells after the last reader moves · `node --test test/projectile-spawn-rows.test.mjs`
