# fh2-engine-render-light-pool-uniform: Flashes and muzzle lights never recompile a shader

- **Player gets:** Explosion and muzzle light land on hulls and deck plate without a frame stall when the light count changes.
- **Feel / skill / environment:** Feel: light you can point at. Skill: none. Environment: the lit hall responds to the fight.
- **Design call:**
- Absorbs `render-frame.light-pool-uniform` and `mine-engine-audits.target-dynamic-light-pool-const`: a fixed 16-slot pool as one shared uniform array, distance early-out, constant slot count so programs never change (three.js recompiles when the light count changes). Flight uses 6 lights today (commit 9b4e9e4305a: all local flashes share a pool of 4 point lights); keep the visual budget, move the count into uniforms.
- Before/after pair: shoot a muzzle-flash frame and an explosion frame in open space plus the Foundry hall still at the same seed before and after; the builder opens both PNGs and says in the commit message what changed. A flash must light the same hulls with the same colour; only the shader recompile goes away.
- **Build:**
1. `dynamicLightPool.js`: allocate 16 slots up front, zero-intensity when idle.
2. Move the lit materials to read the one uniform array; delete per-light add/remove.
3. Test: spawning and retiring 40 flashes never changes the lights hash.
- **Files:** src/render/dynamicLightPool.js, src/render/renderer.js, src/render/nocturne/runtime.js, test/dynamic-light-pool.test.mjs. **Lane:** render
- **Deletes:** Per-flash light object add and remove.
- **Done means on:** Always.
- **Check:** `node --test test/dynamic-light-pool.test.mjs`.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 3
