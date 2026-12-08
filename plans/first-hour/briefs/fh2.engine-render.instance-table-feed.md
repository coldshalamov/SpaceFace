# fh2-engine-render-instance-table-feed: The instance layer is fed straight from the render table, culled and compacted

- **Player gets:** Big fights draw crowds of ships and rocks in a handful of draws instead of hundreds, so the frame holds at sixty.
- **Feel / skill / environment:** Feel: dense fights stay smooth. Skill: more mass on screen, more to throw. Environment: the room's mass is all drawn.
- **Design call:**
- Global plan R2 absorbs Track B (the instance layer, built but off: `leanBodies.js` says "Nothing feeds members yet"). `feedFromPoseTable.js` (276 lines, test and bench importers only) reads the pose table that is being deleted, so it is replaced, not wired: new `tableFeed.js` reads RTB2 through `presented()`.
- Absorbs `render-frame.instance-feed-wire`, `codex.packed-pose-to-instances`, `mine-engine-audits.pres-feed-from-pose-table-wire`.
- Rebuild.E critic 5 (I16): the feed culls every member against the view and shadow frusta and writes compacted per-key ranges (`mesh.count` = visible). `asteroidInstancePool.js` already does per-rock culling today; the feed keeps that behaviour. Static field dressing registers as static members in spatial cells, each with its own bounds.
- Pairing with the previous slot by index when the membership stamps match, by id (open-addressing hash, as `feedFromPoseTable` does) otherwise. Budget: 300 members in under 1 ms main-thread on the owner's laptop. LOD is a per-member choice by projected radius with hysteresis; a LOD switch moves the member between resident keys, never builds.
- Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. New `src/render/instanceLayer/tableFeed.js` (port the hash and compose math of `feedFromPoseTable.js`; read slots through the table reader).
2. Wire it in `renderer.js` where `createLeanBodies` is created (about line 22855) behind no flag: it feeds the families that have archetypes; families not yet moved keep drawing per-entity until their job lands.
3. Rebase: when the floating origin shifts, rebase members atomically with the table (`engine.origin-rapier` contract).
4. Port `test/instance-layer.test.mjs` feed cases to the new feed and `scripts/engine/instance-layer-bench.mjs`.
- **Files:** src/render/instanceLayer/tableFeed.js (new), src/render/instanceLayer/feedFromPoseTable.js, src/render/instanceLayer/instanceLayer.js, src/render/instanceLayer/leanBodies.js, src/render/renderer.js, scripts/engine/instance-layer-bench.mjs, test/instance-layer.test.mjs. **Lane:** render
- **Deletes:** feedFromPoseTable.js and the pose-table feed cases.
- **Done means on:** Constructed at every flight load; families move onto it in the next jobs.
- **Check:** `node --test test/instance-layer.test.mjs`; `node scripts/engine/instance-layer-bench.mjs` (300 members under 1 ms).
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-presented-reader, fh2-engine-render-archetype-id-column, fh2-engine-render-archetype-load-step
- **Wave:** 2
