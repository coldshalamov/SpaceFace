# fh2-engine-render-instance-flip-delete-hull-merge: visualFactory hull code merged into the one archetype builder

- **Player gets:** No visible change; one place builds a hull look.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: the keep list holds: authored tints and lit identity trims survive.
- **Design call:**
- Part 3 of 3. Move the per-entity hull building in `visualFactory.js` onto the archetype builder in `bodyArchetypes.js`; delete the duplicated hull code. As the last `renderer.js` writer of the chain, also remove the renderer imports of `persistentSubmitLanes.js`, `trailTexture.js`, `masslineReleaseArc.js` and `foundryVisualReservePlan.js` so `render-dead-delete` can delete those files. Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Merge the hull build paths; keep tint and trim as instance channels.
2. Remove the four renderer.js imports named above.
3. Run the look gate and open the PNGs; if the trim changed, fix before committing.
- **Files:** src/render/visualFactory.js, src/render/instanceLayer/bodyArchetypes.js, src/render/renderer.js, test/lean-bodies-archetypes.test.mjs. **Lane:** render
- **Deletes:** The duplicated hull code in visualFactory.js.
- **Done means on:** Always.
- **Check:** `node --test test/lean-bodies-archetypes.test.mjs`; look-gate stills opened by eye.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-flip-delete-batchers, fh2-perf-closed-hull-merge, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 4

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Delete the load-time merge only after every closed-list hull ships merged at cook time.
- **Depends on:** fh2-engine-render-instance-flip-delete-batchers, fh2-perf-closed-hull-merge, fh2-perf-frame-bench, fh2-perf-main-lane-bench

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=swarm-r1-t900`
- Before number (source): Player root draws, once.
- Target: Player root at most 8 draws after the delete.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
