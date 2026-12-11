# fh2-gap-pool-caps-table: Every pool has a lifetime and a cap, and a test fails if one grows without bound

- **Player gets:** A 30-minute session no longer slowly eats memory: debris, wrecks, decals, particles and bolts have fixed caps and lifetimes.
- **Feel / skill / environment:** Feel: hour three plays like minute three. Skill: none. Environment: debris fades by age and distance, never pops.
- **Design call:** One table `POOL_CAPS` in `src/core/poolCaps.js`: {name, cap, maxAgeSec, evict}. Initial: debris 300 / 20 s, wrecks 40 / 90 s (nearest kept), decals 120 / 60 s, particles 600, bolts 1200. Every pool registers at creation and evicts per policy rather than exceed its cap. A soak test steps the sim 60000 ticks with a spawning script and asserts each pool stays at or under cap and tracked list lengths stop growing.
- **Build:** 1. Create `poolCaps.js` and the registry. 2. Move debris, wreck, decal, particle and bolt pools to register. 3. Soak test.
- **Files:** `src/core/poolCaps.js`, `src/core/coreSystem.js`, `src/combat/projectilePool.js`, `test/gap-pool-caps.test.mjs`. **Lane:** sim
- **Deletes:** Per-system private caps and magic numbers for the same pools.
- **Done means on:** Always on; no setting.
- **Check:** `node --test test/gap-pool-caps.test.mjs`; `npm run -s check:sim` (re-record if eviction changes it)
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-33
- **Wave:** 2

## Changed approach

12-10 Manager P (terra, 3 min, nothing built): `src/combat/projectilePool.js` does not exist; bolt admission lives in `src/combat/projectileFlight.js`, wreck retirement (with durable markers) in `src/systems/aftermathWrecks.js`, GPU particles in `src/render/vfx/gpuParticlePool.js` (several families). DESIGN CALL: build `src/core/poolCaps.js` (the POOL_CAPS table plus `registerPool(name, {count(), evictOldest(n)})` and a `checkPoolCaps()` helper) and make each LIVE owner register itself and read its cap from the table: bolts (projectileFlight admission, cap 1200, keep the fold-at-cap rule), wrecks (aftermathWrecks: evict farthest-oldest past cap but KEEP the durable marker, delete only the body), debris and decals in their existing modules, particles (one cap per gpuParticlePool family summing to 600). Delete each module's private cap constants in the same job. The soak test drives the real systems for 60000 ticks (swarm12 scene script) and asserts counts stay under caps. Edit all the files this needs; the job entry's file list is a floor not a ceiling.

Second try 12-10 (terra, 5 min, nothing built): the job spans sim and render owners (floorMarks.js, gpuParticlePool.js, fragmentFamilies.js, quarksSystem.js) that a sim-only soak cannot verify. SPLIT: this job is now the SIM HALF ONLY: `src/core/poolCaps.js` (table + registerPool + checkPoolCaps) with the TWO sim pools registered and reading their caps from it: bolts (src/combat/projectileFlight.js admission, today 420; table value 1200 only if the fold-at-cap rule and the render capacity allow it, else keep 420 and record the number as the table value) and arena wrecks (src/systems/aftermathWrecks.js, today 8, which removes durable markers on eviction: keep the marker, drop only the body). The soak drives these two live systems for 60000 ticks. The render pools (debris, decals, particles) are the follow-up job fh2-gap-pool-caps-render, which registers them with the same table.
