# fh2-engine-render-rtb2-continue-receipt: The held Continue admission path reads RTB2

- **Player gets:** No visible change. One step of the worker's publishing work is removed in the follow-up job (fh2-engine-render-worker-single-publish), which is why these reader moves come first.
- **Design call:** The worker publishes the pose table (simPoseTable), the committed combat frame and the draw packet, and also the render table (RTB2). The target is RTB2 only. fh2-engine-render-worker-single-publish was skipped twice because main-thread readers still consume the old publications. This job moves ONE group of readers onto RTB2, so every step leaves the game whole (the old writers stay until the single-publish job deletes them).
- **Build:**

- **Files:** src/core/simLaneMain.js, src/runtime/laneSimulationService.js, src/core/presentationRunner.js, src/runtime/localCombatPublication.js, test/render-table-combat-groups.test.mjs. **Lane:** sim
- **Deletes:** the reader code paths that consumed the old publication, in the same job. The writers stay for the next job.
- **Done means on:** Every Swarm and Adventure frame on the default launch reads RTB2 for these bodies.
- **Check:** node --test on the touched tests through own-tree; node scripts/engine/behaviour-lock.mjs check (private --dir) must keep every replay exact, since this moves publication only.
- **Budget:** 1. The held Continue admission path (simLaneMain.js around :605 and :939) and presentationRunner's createCommittedCombatPictureHost still wait on the committed combat frame and draw packet. Move them to RTB2 and the render table's own receipt.
2. Delete the committed-combat-frame reader code those paths used (not the writers).
3. Keep the in-page sim and non-shared worker transport working: they feed RTB2 too. minutes.

## Risk tier and checks

Tier 3. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Stop rules

- Hard budget; at the budget commit what is green and wired in, or revert with two lines on why.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
