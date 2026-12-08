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
