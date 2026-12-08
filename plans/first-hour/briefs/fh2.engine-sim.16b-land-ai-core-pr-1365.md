# fh2-engine-sim-16b: The first AI-core branch is landed so the rest of the AI jobs have files to edit

- **Player gets:** Pack enemies in Swarm think on the shared core at a fraction of the cost; the fight reads the same.
- **Feel / skill / environment:** Feel: more of the tick left for the player. Skill: enemy tells stay as legible as before. Environment: enemies still route around the hall.
- **Design call:**
  - Makes PR 1365 (lane1/rebuild-a-ai-core, stage 1a: pack kinds on rows in src/ai/core/brain.js, steer and write in the aiPorts slot, csrGrid.js, bench --crowd=40) a schedulable id; jobs 15 to 28b depend on this id instead of on a pull request, and the "(from fh2-engine-sim-16b)" file notes in those briefs mean the files exist once it lands. The lead lands it with the plumbing merge (merge-tree, commit-tree, guarded update-ref, then `git checkout HEAD --` the branch's paths; never `git merge`) after the local gate: its new tests, `npm run -s check:sim`, and the lock in a private dir. Its replay moves are re-recorded right after, onto the base of job 44.
  - It ends with the branch in master and the lock re-recorded, or with a revert and two lines why.
- **Build:**
1. Run the PR's tests and gates through own-tree; land the branch by plumbing merge.
2. Re-record the lock replays it moved into design/program/engine/replays in a path-only commit.
- **Files:** src/ai/core/brain.js, src/ai/core/worldView.js, src/ai/core/geometry.js, src/ai/core/csrGrid.js, src/systems/aiPorts.js, src/systems/tacticalAI.js, design/program/engine/replays (the moved expected files). **Lane:** sim
- **Deletes:** The pack-kind branches the PR already removes from the stack.
- **Done means on:** Pack kinds run as rows on the default route. No flag, no default-off switch.
- **Check:** node --test on the PR's test files; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check after the re-record.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-44
- **Wave:** 1
