# fh2-engine-render-instance-pickups-bolts: Pickups, chips, mines and beacons draw as instances

- **Player gets:** A kill showers loot that bobs and glints without cost; big kills no longer hitch.
- **Feel / skill / environment:** Feel: kills pay out visibly. Skill: collect while in motion. Environment: none.
- **Design call:**
- Absorbs `render-frame.bodies-pickups-bolts`, `ovh.instance-rocks-pickups-wrecks` (pickups and chips), and `overhaul-late.pickups-with-body` (the flat white diamond gets a body and light). Pickups, credit chips, mines (and vectormines), beacons and payload/containers; bob and spin from a time uniform with an id phase; beacon blink the same way.
- Projectile and energy-card bolts stay on the weapons presenter pool, unchanged (the particle jobs own them).
- Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Register archetypes; map rows in `tableFeed`.
2. Delete the per-entity pickup meshes built by `pickupShapes.js` after the feed draws them.
- **Files:** src/render/instanceLayer/tableFeed.js, src/render/instanceLayer/bodyArchetypes.js, src/render/pickupShapes.js, src/render/visualFactory.js, src/render/renderer.js. **Lane:** render
- **Deletes:** Per-entity pickup and mine meshes.
- **Done means on:** Every drop in the first hour.
- **Check:** `node --test test/instance-layer.test.mjs`; `node scripts/engine/world-stills.mjs` loot still.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-ships-crowd, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 3

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
