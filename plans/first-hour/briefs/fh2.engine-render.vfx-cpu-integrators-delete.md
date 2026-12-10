# fh2-engine-render-vfx-cpu-integrators-delete: The CPU particle engine inside the effects file is deleted

- **Player gets:** Big fights cost less per frame because sparks, smoke, debris and flow no longer run on the main thread.
- **Feel / skill / environment:** Feel: no frame drop in fights. Skill: none. Environment: none.
- **Design call:**
- Global plan R4: "the lean pool takes every family, vfx.js and quarks shrink". The four `fh2.look-world.particle-*` briefs add spark and ember families, move callers and delete quarks. They leave the in-file CPU integrators, the volume-smoke fallback (`vfx.js` about 3560) and `vfx/forceParticleFlow.js` (433 lines). F4-VFX deletes about 6,000 lines of `vfx.js`.
- After the callers moved, delete each remaining CPU simulation loop in `vfx.js` whose family the pool owns, the volume smoke (smoke is the pool's `puff` family), and `forceParticleFlow.js` (its flow becomes a streak preset; check callers with `git grep forceParticleFlow`).
- Takes over from `lean-gates-delete-render`: deletes the non-lean arms at `vfx.js` 1478, 1989, 3559 and 17856 and the shard, streak and puff CPU integrators, then the rest of the CPU particle engine. Sole writer of those vfx.js lines.
- **Build:**
1. List CPU loops left: `git grep -n -E "integrate|stepParticles|cpuParticle" -- src/render/vfx.js`; delete those with a pool equivalent.
2. Move `forceParticleFlow` callers to the `streak` preset in `fragmentFamilies.js`; delete the module.
3. Add the cap test: the pool's total capacity stays 6,000 (call 1 density target) and overflow retires the oldest.
- **Files:** src/render/vfx.js, src/render/vfx/forceParticleFlow.js, src/render/vfx/gpuParticlePool.js, src/render/vfx/fragmentFamilies.js, test/vfx-particle-transport.test.mjs, test/gpu-particle-cap.test.mjs (new). **Lane:** render
- **Deletes:** The CPU particle loops, volume smoke, forceParticleFlow.js.
- **Done means on:** One engine.
- **Check:** `node --test test/gpu-particle-cap.test.mjs test/vfx-particle-transport.test.mjs`; `node scripts/engine/world-stills.mjs` fight still.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-particle-legacy-spall-delete, fh2-engine-render-lean-gates-delete-render, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 3

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
