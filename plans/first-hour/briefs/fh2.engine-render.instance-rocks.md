# fh2-engine-render-instance-rocks: Rocks and field dressing draw as instances

- **Player gets:** Hundreds of rocks fill an arena and still fly at full frame rate, each with its own face and ore.
- **Feel / skill / environment:** Feel: the room is full of mass. Skill: choose the right rock from a crowd. Environment: rocks are the weapon, so many of them must be cheap.
- **Design call:**
- Absorbs `render-frame.bodies-rocks`, `rc.rocks-surface` (the one triplanar program), `ovh.instance-rocks-pickups-wrecks` (rocks part) and `asteroidInstancePool.js`. The 5 displacement variants share one icosphere LOD0, vertex displacement, the 36-triangle far hull from `render-frame.cook-lods`, and ore kind in instanceColor.
- Per-rock radius is the instance scale. The pool's per-rock view and shadow culling moves into the feed.
- Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Register one archetype per variant from the cooked table; map `asteroid` rows to it in `tableFeed`.
2. Delete `asteroidInstancePool.js` after the feed draws every rock; field dressing registers as static members at sector load.
3. Delete per-entity rock Object3D creation in `visualFactory.js`.
- **Files:** src/render/asteroidInstancePool.js, src/render/instanceLayer/bodyArchetypes.js, src/render/instanceLayer/tableFeed.js, src/render/visualFactory.js, src/render/rockSurfaceLibrary.js, src/render/renderer.js, test/asteroid-instance-structure.test.mjs. **Lane:** render
- **Deletes:** asteroidInstancePool.js, the per-entity rock mesh path.
- **Done means on:** Every arena and sector draws rocks this way.
- **Check:** `node --test test/instance-layer.test.mjs`; `node scripts/engine/world-stills.mjs` Foundry round-12 still, open the PNG.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-table-feed, fh2-engine-render-instance-appearance-channels, fh2-look-world-texture-sharpness, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** The win is deleting the per-entity rock Object3D and the pool second visibility path. This job is the gate for the chain (ships-crowd, pickups-bolts, debris-wrecks, flip-delete, hull-merge, dead-delete).
- **Depends on:** fh2-engine-render-instance-table-feed, fh2-engine-render-instance-appearance-channels, fh2-look-world-texture-sharpness, fh2-perf-frame-bench, fh2-perf-main-lane-bench

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700`
- Before number (source): prepareFrame p50 and scene object count in the rock-heavy still.
- Target: Scene objects and prepareFrame p50 lower past noise or the chain stops.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it. This job is in the early render chain (stage 5a): it runs on the render lane from day 1, beside the sim stage, and the rocks job is the go or no-go for the whole instance chain.
