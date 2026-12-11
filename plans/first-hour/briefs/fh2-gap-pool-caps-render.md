# fh2-gap-pool-caps-render — render pools register in the one POOL_CAPS table (follow-up of fh2-gap-pool-caps-table sim half)

**Lane:** render. **Budget:** 80 minutes. **Risk tier:** 2.

## What the player gets
A long session no longer slowly grows debris, decals or particles: each pool has a cap and a lifetime from one table and evicts the oldest instead of growing; hour three plays like minute three.

## The work
Using `src/core/poolCaps.js` (landed by the sim half), register and read caps from the table in: `src/render/floorMarks.js` (decals 120 / 60 s), `src/render/vfx/gpuParticlePool.js` (families summing to 600), `src/render/vfx/fragmentFamilies.js` and `src/render/vfx/quarksSystem.js` (debris 300 / 20 s). Evict oldest, fade by age and distance, never pop. Delete each module's private cap constants in the same job. A focused test steps the real pools past their caps and asserts counts hold; `checkPoolCaps()` reports every registered pool.

## Wired-in
Every render pool in the live frame registers at creation; no flag.
