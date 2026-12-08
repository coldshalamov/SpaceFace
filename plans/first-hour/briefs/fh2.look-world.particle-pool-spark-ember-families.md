# fh2-look-world-particle-pool-spark-ember-families: Sparks, embers and slag spits come from the one GPU particle pool

- **Player gets:** Impacts throw bright streaks that bounce off the Foundry plate and fall; kills and fires shed glowing embers that cool from white to orange to dark; big fights stay smooth because none of it costs the main thread per particle.
- **Feel / skill / environment:** Feel: hits have heat. Skill: a bigger throw throws more and hotter sparks, so power reads at a glance. Environment: in the hall, sparks obey the floor; in space they do not.
- **Design call:**
  - README R4: one particle engine; call 1 density target: at most 6,000 GPU particles. The pool owns three families (`GPU_PARTICLE_FAMILIES`: shard, streak, puff). This job ONLY adds two families and their tests; `fh2-look-world-particle-pool-callers-move` moves the callers.
  - Families: `spark` (additive streak, life 0.25 to 0.7 s, HDR start 4, velocity-aligned stretch, drag 1.2, floor bounce restitution 0.35 when a floor plane is set) and `ember` (additive point sprite, life 0.8 to 2.4 s, colour ramp white 0xfff4d0 to orange 0xff8a3d to dull red 0x3a0a00 over life, buoyancy up when no floor plane, gravity down when one is set).
  - Floor plane: a single setter `pool.setFloorPlane(y | null)` on the pool; the Foundry set calls it at mount with the deck height from the floor law (`fh2-feel-environment-floor-law-always-on`, which makes the floor law unconditional in the hall) and clears it at unmount; space arenas never call it. No flag.
  - Capacity accounting: total 6,000 = existing shard 1,200 + streak 1,200 + puff 1,200 (read the real constants and keep their sum) + spark 1,800 + ember 1,200 trimmed so the sum is exactly 6,000 (shave puff or shard first and say which). Past capacity spawns are dropped, never allocated.
  - Slag spit: an ember spawn (burst of 6, speed 90 to 160, upward in the hall plane) on the sustained furnace and slag source rows registered in `fh2-look-world-foundry-light-splat-sources`; the pool exposes `spawnEmber(x, y, z, vx, vy, vz, seed)` and that job's source call site calls it.
  - Determinism: jitter from `hash32(eventId, i)`.
- **Build:**
  1. Add the two families to `gpuParticlePool.js` (GLSL age, colour ramp, floor bounce uniform) and `setFloorPlane`.
  2. `test/gpu-particle-spark-ember.test.mjs` (new): capacity cap and the 6,000 sum, no allocation after warm, ramp endpoints, bounce only with a plane, deterministic spawn.
  3. Update `test/lean-effects-pool.test.mjs` for the new family list.
- **Files:** `src/render/vfx/gpuParticlePool.js`, `test/lean-effects-pool.test.mjs`, `test/gpu-particle-spark-ember.test.mjs` (new). **Lane:** render
- **Deletes:** Nothing here; the callers job deletes the CPU loops.
- **Done means on:** Lands as pool capability with its callers in the next job; the pair ships the same wave.
- **Check:** Own-tree `node --test test/lean-effects-pool.test.mjs test/gpu-particle-spark-ember.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 3
