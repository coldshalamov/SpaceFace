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
- **Depends on:** fh2-engine-render-presented-reader, fh2-engine-render-archetype-id-column, fh2-engine-render-archetype-load-step, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** A family either moves fully or stays on the per-entity path until its own job. Judged on prepareFrame, not draw count (the 42 colour draws at round 6 already meet the draw target).
- **Depends on:** fh2-engine-render-presented-reader, fh2-engine-render-archetype-id-column, fh2-engine-render-archetype-load-step, fh2-perf-frame-bench, fh2-perf-main-lane-bench

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700`
- Before number (source): prepareFrame p50 and scene object count, once.
- Target: Feed under 1 ms at 300 members; kill rule: if after instance-rocks prepare+draw has not fallen at least 2 ms at foundry-r12-t700, stop the rest of the chain and re-plan.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it. This job is in the early render chain (stage 5a): it runs on the render lane from day 1, beside the sim stage, and the rocks job is the go or no-go for the whole instance chain.

## Changed approach

Two terra runs (12-10 evening) stopped without code: RTB2 archetype ids name cooked archetypes while the lean-body registry keys on visual keys derived from exemplar build inputs, and there is no family-ownership handoff that resolves the keys AND suppresses the ordinary entity draw (feeding without it double-renders). Before retrying, a prior job must publish one visual-key to RTB2 archetype-id map and one "family owned by instance layer" flag the entity draw reads; then build the feed on top.

## Changed approach (2)

Three terra runs stopped with no code: the job is too big for one packet (pose + appearance + driven parts + visibility + shadow + collisions + frame order). Split into slices, each its own job with its own commit: (a) feed pose-only for registered families that have no driven parts and no appearance channel (rocks, static debris) and set the ownership flag only for those members, ordinary mesh suppressed; (b) add culling/compaction; (c) appearance/driven parts (already tracked as instance-appearance-channels). Slice (a) is the next job; keep the old feed test/bench ported.

## Changed approach (3, 12-11 01:30) — THIS JOB IS NOW SLICE (a) ONLY

Scope is exactly: pose-only feed (instanceLayer reading the pose table through tableFeed.js) for registered families with no driven parts and no appearance channel (rocks, static debris), the key-to-archetype map and ownership flag from fh2-engine-render-instance-family-handoff (landed) set only for those members, the ordinary entity mesh for those members suppressed (no double render), the layer constructed at every flight load, old feedFromPoseTable.js cases for those families deleted, test/instance-layer.test.mjs and the 300-member bench ported. Culling/compaction is job fh2-engine-render-instance-table-feed-b; appearance and driven parts are instance-appearance-channels. A landing of (a) alone is DONE for this job id.

## Changed approach (4, 12-11 01:40) — needs the lead's design call

Fourth terra stop (4.2 min, no code). New fact: rocks are already instanced by src/render/asteroidInstancePool.js (1410 lines; renderer.js imports it, and it submits separately from entity-root visibility), so an ownership flag cannot prevent double render; there would be two instanced rock renderers. One system must win. Proposed: (a0) make asteroidInstancePool the render half of the instance layer for the rock family: the layer's tableFeed supplies poses (from the pose table) to the pool instead of per-entity mesh transforms, the flag is set for rocks, per-entity mesh updates for rocks are deleted; (a1) fold the pool's draw/cull into instanceLayer.js and delete the pool. Do (a0) alone first. Lead: confirm (a0)/(a1) or choose another.

## Changed approach (5, 12-11 lead call, BINDING) — THIS JOB IS NOW (a0) ONLY

The lead approved the (a0)/(a1) split. Scope of this job: feed the existing `src/render/asteroidInstancePool.js` from the render table through `tableFeed.js` (poses read through `presented()`), so the pool is the render half of the instance layer for rocks. The ownership flag is set for rocks and the per-entity mesh updates for rocks are deleted in the same change. There is never a double render: the pool is the one system drawing instanced rocks at this commit. Folding the pool into `instanceLayer.js` and deleting it is job `fh2-engine-render-instance-table-feed-a1`. Files now also include src/render/asteroidInstancePool.js. Culling/compaction beyond the pool's existing per-rock culling is `-b`. Landing (a0) alone is DONE for this job id.

## Note (12-11 R3): leanBodies.js is gone
`fh2-wire-bodies-lean-default` (f502c11cc98) took the delete branch: `leanBodies.js`, `BODIES_LEAN_DEFAULT` and the renderer walks are deleted; `instanceLayer.js` stays. Build a0 on `instanceLayer.js`, `tableFeed.js` and `asteroidInstancePool.js` only; ignore any leanBodies references above. Create the layer where the pool is created in renderer.js.

## Changed approach (6, 12-11 R3, BINDING) — builder is now a Sonnet subagent; fifth terra stop

Terra's receipt (no code): after f502c11cc98 deleted the family-handoff map and visibility hook, `presented(id)` in `src/render/presentedFrameRecord.js` resolves only `state.entities` and returns x, z, rot, and prefers representative/fence data over the render table; the render table writer (`src/core/renderTable.js`) enumerates `state.entities` only, while the pool also draws field and dressing rows separately; asteroid decorative three-axis tumble lives outside the presented pose. The lead's call stands (a0 alone): the pool is the one rock renderer. Scope, one deliverable: (1) `presented()` resolves rock rows (entities AND field/dressing rows the pool draws) from the render table with x, z, rot; (2) the pool reads its rock poses through `presented()` instead of per-entity mesh transforms, keeping its own decorative tumble and its pending-admission fallback; (3) the per-entity mesh transform updates for rocks are deleted (the pool owns them; no double render); (4) port the pool tests. No `tableFeed.js` new file is required if the pool reads `presented()` directly; do not invent the ownership flag map again. Files now also: src/render/presentedFrameRecord.js, src/core/renderTable.js (writer: add field rows only if the pool needs them there, and note that it touches the sim-lane render table: no sim state change), and the tests importing them.
