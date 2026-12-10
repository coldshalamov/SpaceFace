# fh2-perf-scene-walk-delete: The per-frame scene matrix walk is deleted: closed-list roots update explicitly, scenery once

- **Player gets:** The frame stops updating matrices for the whole visible scene. Replaces static-matrices-freeze, which shaved a walk that should not exist.
- **Design call:** After the instance flip the scene holds instance meshes (matrixAutoUpdate false, written once per frame by the feed) and a closed list of roots. Replace updatePresentedSceneMatrices (renderer.js:36607) with an explicit update of closed-list roots plus once-at-placement updates for static scenery. Delete the sfMatrixFrozen and static-LOD-leaf pruning (staticChildMatrices.js). Scene stays under about 150 objects at swarm12.
- **Build:**
1. Explicit root updates.
2. Delete prune hacks and walk.
3. Bench.
- **Files:** src/render/presentedSceneMatrices.js, src/render/staticChildMatrices.js, src/render/renderer.js, src/render/arenaSets/foundrySet.js. **Lane:** render
- **Deletes:** updatePresentedSceneMatrices walk and staticChildMatrices.js.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-flip-delete, fh2-perf-frame-bench, fh2-perf-prepare-spine, fh2-perf-main-lane-bench
- **Wave:** 4 (performance stage 5, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700`
- Before number (source): matrixWorld updates per frame and prepareFrame p50, once.
- Target: Matrix updates at most the closed-list size; scene objects under 150.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 90 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
