# fh2-engine-render-instance-flip-delete-batchers: The old rigid and opaque batchers are deleted

- **Player gets:** No visible change; the crowd draws only through the instance layer, with thousands fewer lines to compile.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Part 2 of 3 of the flip delete. After part 1 nothing calls these files: delete `rigidOpaqueBatch.js`, `rigidOpaqueBatchPolicy.js`, `rigidBatchShadowGate.js`, `opaqueMaterialBatch.js`, `compiledWorldDrawCommands.js` and every import of them in `renderer.js`; confirm with `git grep` before each file. Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Delete each file and its imports; `git grep` the exported names.
2. Delete tests that pinned the batchers; rewrite any that pinned a draw count with the instance-layer rule in the message.
3. Run the look gate stills and open both.
- **Files:** src/render/rigidOpaqueBatch.js, src/render/rigidOpaqueBatchPolicy.js, src/render/rigidBatchShadowGate.js, src/render/opaqueMaterialBatch.js, src/render/compiledWorldDrawCommands.js, src/render/renderer.js, test/no-per-entity-crowd-meshes.test.mjs. **Lane:** render
- **Deletes:** The rigid and opaque batchers.
- **Done means on:** Always; the only crowd draw route.
- **Check:** `node --test test/no-per-entity-crowd-meshes.test.mjs test/lean-bodies-archetypes.test.mjs`; the look-gate stills opened by eye.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-flip-delete, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 4

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Same note on compiledWorldDrawCommands.js. Remove opaqueMaterialBatch.js from the file list.
- **Depends on:** fh2-engine-render-instance-flip-delete, fh2-perf-frame-bench, fh2-perf-main-lane-bench

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700`
- Before number (source): Draw calls and program switches, once.
- Target: No regression in draw calls; about 5,000 lines deleted.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 75 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
