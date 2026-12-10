# fh2-engine-sim-a1-land-pr1365-grid: The counting-sort neighbour grid (csrGrid.js) lands first, with the real-batch crowd bench flag

- **Player gets:** No visible change. Fields, loot and target lookups can move onto the one grid straight away, and the crowd bench spawns through the real wave path.
- **Design call:** Land src/core/csrGrid.js (new in PR 1365, a correct counting-sort grid) and the scripts/bench-sim-fight.mjs --crowd=N flag (through the real materializeWaveBatch) with scripts/sim-crowd-stress.mjs, applied onto today's master by the three-way apply the parent brief describes (git diff <merge-base> refs/remotes/pr/1365 -- <path> | git apply --3way). Do not merge the branch. Resolve scripts/bench-sim-fight.mjs by keeping both sides. Add a test that the grid equals a brute-force neighbour query. This job is one piece of fh2-engine-sim-a1-land-pr1365, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2.engine-sim.a1-land-pr1365.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Start the own-commit begin for the three paths plus the new test.
2. Apply csrGrid.js and the two scripts from the PR onto master; resolve the bench conflict keeping both sides.
3. Add test/csr-grid.test.mjs: grid query equals brute force over random fixtures.
- **Files:** src/core/csrGrid.js, scripts/bench-sim-fight.mjs, scripts/sim-crowd-stress.mjs, test/csr-grid.test.mjs. **Lane:** sim
- **Deletes:** Nothing (the callers arrive in sim-36, sim-54, sim-55a and the AI core piece).
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile --crowd=60 (through game-lock)`
- Before number (source): bench runs with the --crowd flag through materializeWaveBatch; csr-grid test, once before.
- Target: Grid test equals brute force; the crowd bench runs; check:sim unchanged.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 50 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
