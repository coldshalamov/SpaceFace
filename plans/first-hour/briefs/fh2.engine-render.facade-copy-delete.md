# fh2-engine-render-facade-copy-delete: Bodies are copied once, not five times

- **Player gets:** A crowded fight spends far less main-thread time on bookkeeping, so frames stay even.
- **Feel / skill / environment:** Feel: even frames in fights. Skill: none. Environment: none.
- **Design call:**
- Dossier 07: the main thread copies each body about five times: facade, `presentationWorld`, `snapshotFence`, `syncEntityViews`, the scene walk. After the fence, delete `presentationWorld.js` (1,695 lines) and the facade pose conversion at `simLaneMain.js` 1196-1410.
- Per-entity Object3D sync survives only for the closed list (resident actors); everything else is drawn from the feed.
- Single-writer note: this job is the only writer of `src/core/simLaneMain.js` for the copy removal; the main-lane delete (wave 1) landed first.
- **Build:**
1. Delete `presentationWorld.js` after its last reader moves to `presented()`.
2. Delete the facade pose writer in `simLaneMain.js`.
3. Re-point `syncEntityViews` at the closed list only.
- **Files:** src/render/presentationWorld.js, src/core/simLaneMain.js, src/render/renderer.js, src/render/presentationQueries.js. **Lane:** render
- **Deletes:** presentationWorld.js, the second facade pose writer.
- **Done means on:** The only route.
- **Check:** `node --test test/presented-reader.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-fence-delete, fh2-perf-main-lane-bench, fh2-perf-frame-bench
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** leanTransport.copyTableToFacade is the one surviving facade pose writer (rebuild.E:163); delete the simLaneMain facade writer and the rest. Delete presentationWorld.js only after syncEntityViewsSteps (renderer.js:30776) runs on the closed list.
- **Depends on:** fh2-engine-render-fence-delete, fh2-perf-main-lane-bench, fh2-perf-frame-bench

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/main-lane-bench.mjs --scene=swarm6`
- Before number (source): Facade copy ms per frame at 400 bodies, once.
- Target: At most 0.2 ms per frame.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it. This job is in the early render chain (stage 5a): it runs on the render lane from day 1, beside the sim stage, and the rocks job is the go or no-go for the whole instance chain.
