# fh2-engine-render-particle-overdraw-budget: The soft smoke and glow cap how much screen they cover, and the sprites stop paying for empty corners

- **Player gets:** A god-mode screen full of shots, sparks and smoke stays smooth on a laptop GPU, because big additive sprites are bounded by the screen area they cover, not only by how many exist. Hero moments (your kills, boss hits, a big throw landing) are never the thing that gets trimmed.
- **Feel / skill / environment:** Feel: a loud screen that still runs. Skill: readable fights at high rank. Environment: none.
- **Lane:** render (VFX: Sonnet only). **Risk tier:** 2.
- **Design call:**
  - Count caps already exist (`fh2-look-world-particle-pool-spark-ember-families`: at most 6,000 pooled GPU particles) and saturation already evicts the weakest resident (`EVICT_PROBE`, priority in `gpuParticlePool.js`). On the GPU the cost of particles is fragment fill, not count: forty large smoke puffs can cost more than 4,000 sparks. Count caps do not see that. Two changes, both fixed data, neither adaptive.
  - 1. Cover ledger. Each family spawn adds `cover = size0 * size1-peak` projected to pixels at the preset's scene resolution (a single multiply by the camera's pixels-per-world-unit, read once per frame) to a ring of 16 time buckets (100 ms each, `Float32Array`, no allocation) indexed by expiry time. `POOL_COVER_BUDGET` is a constant per preset in `videoSettingsDefaults.js` next to `particleQuality`: High 6.0, Balanced 3.5, Low 2.5, igpu60 2.5, phone and integrated 1.5 (units: multiples of the scene's pixel count, summed over live additive and soft particles; the numbers are starting values the lead may change after one T4 read, they are data). A spawn that would exceed the budget is handled by family: `spark` and `ember` (tiny, cheap) are never dropped; `puff` and `streak` first have their `size0` clamped to 60% once, then are dropped; `priority` spawns (player kills, boss hits, tether snaps, big throw landings; the field already exists) may exceed the budget by 40% and evict a non-priority resident, never the reverse.
  - 2. Tight-fit sprites. The pool draws each particle as a four-vertex quad; for round soft sprites (`puff`, glow, ember halo) about 21% of every quad is corner pixels that shade to zero alpha. Replace the quad with an eight-vertex octagon (same UVs mapped to the octagon, scaled so the inscribed circle matches the old radius) for the round families, built once in `baseGeometryFrom`. Streaks and shards keep their stretched quads. Vertex cost is trivial; fragment saving is the point.
  - The budget is a spawn-time rule in the pool, deterministic given the same spawns (it reads event time, not frame time), so it never flips quality during play. No setting, no key.
  - Look gate: a god-rank swarm still (shot storm) on High and on integrated before and after. Pass rule: sparks and embers fully intact; smoke density reads the same on High (budget not reached); on integrated the smoke may be thinner but kill flashes and boss hits are untouched.
- **Build:**
  1. Cover ledger ring and the per-preset constants, wired into the one spawn path of the pool (`spawn`/`spawnEmber` and the families' call sites already move to the pool in `particle-pool-callers-move`).
  2. Octagon base geometry for `puff`, glow and ember families.
  3. Test through the live pool: spawn 500 puffs and 4,000 sparks through the real spawn path with and without `priority`; assert sparks never drop, puffs clamp then drop past budget, priority exceeds by at most 40%, the ledger returns to zero after 2 s of event time, and zero allocations over 600 spawn ticks.
  4. One shot-storm still on High and one on integrated, opened by eye.
- **Files:** src/render/vfx/gpuParticlePool.js, src/core/videoSettingsDefaults.js, test/lean-effects-pool.test.mjs, test/gpu-particle-spark-ember.test.mjs, test/gpu-particle-cover-budget.test.mjs (new).
- **Deletes:** The quad-only base geometry for round families.
- **Done means on:** Every preset, default launch.
- **Check:** see Risk tier and checks.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-particle-pool-callers-move, fh2-engine-render-gpu-frame-split, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu
- **Wave:** 5

## Risk tier and checks
Tier 2 (VFX behaviour in one module; no sim). Checks: `node --test test/lean-effects-pool.test.mjs test/gpu-particle-spark-ember.test.mjs test/gpu-particle-cover-budget.test.mjs test/vfx-particle-transport.test.mjs test/particle-priority-index.test.mjs`. `check:sim` does not run (render-only, driven by events the sim already emits). Two stills (High and integrated shot storm) from `scripts/engine/world-stills.mjs`, opened by eye.

## Done when
- A god-rank shot storm on High reads as loud as before; sparks, embers and kill flashes are all there.
- On integrated the screen is a little thinner in smoke, never in sparks or hero hits.
- Round smoke and glow have no visible corners or edge change.
- Number: the `world` pass milliseconds in the gpu-frame-split record at the god-rank storm scene on the integrated preset; before: first split read; target: at least 15% lower with hero effects unchanged.

## Stop rules
- Budget 60 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Octagon quad first (about 21 percent fewer shaded pixels for round sprites). Cover ledger only if the vfx group measures above about 1.5 ms; its cover numbers are starting values.
- **Depends on:** fh2-look-world-particle-pool-callers-move, fh2-engine-render-gpu-frame-split, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu --hide=particles on the shot-storm still`
- Before number (source): Transparent group GPU ms, once.
- Target: Delta past noise or drop the cover ledger and keep the octagon.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 60 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-frame-bench-gpu: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
