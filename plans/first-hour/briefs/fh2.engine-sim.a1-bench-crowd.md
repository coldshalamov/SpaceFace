# fh2-engine-sim-a1-bench-crowd: the swarm12 crowd bench keeps a real crowd alive for the whole measured span

- **Player gets:** No visible change. The bench the AI-core landing is judged on measures a real crowded fight.
- **Why:** two attempts at fh2-engine-sim-a1-land-pr1365 were judged on `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile`. Both runs ended with one ship and no active run, and the pack row read 0.04 ms/step, so the bench does not represent a crowded fight. A port that costs more in a real crowd would pass unseen.
- **Design call:** In `scripts/bench-sim-fight.mjs`, make the measured span keep the run active with a real crowd: top the room up through the existing `--crowd=N` path (real `materializeWaveBatch`) on a cadence so the AI-ship count stays at N (default 30 for swarm12 when `--profile` is on) for every measured step, keep the player alive (the existing keepAlive), and print per-step mean AI-ship count so a reader sees the crowd was there. Fail the bench (non-zero exit, plain message) if the mean AI-ship count over the measured span is under half the target. No new flags beyond making crowd the default for `--scene=swarm12 --profile`; old runs without `--profile` stay as they are.
- **Build:**
1. Find why the run ends with one ship (kills outpace the top-up, the run ends, or the span restarts) and fix it in the bench, not in game code.
2. Print the mean AI-ship count and the `tacticalAI` and `tacticalAI.pack` ms/step rows.
3. One test in `test/bench-sim-fight-crowd.test.mjs` that runs a short crowd bench (e.g. --steps=300 --warm=60) through the real script and asserts the mean crowd count is at or above the half-target floor.
- **Files:** scripts/bench-sim-fight.mjs, test/bench-sim-fight-crowd.test.mjs (new). **Lane:** sim
- **Deletes:** nothing.
- **Budget:** 50 minutes.
- **Depends on:** none

## Risk tier and checks

Tier 2. Bench script only; no game code. Check: the new test through own-tree, then one `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile` read once (report the crowd count and the tacticalAI rows).

## Done when

- The profile run reports a mean AI-ship count near the target for the whole measured span, and tacticalAI.pack reads a real number (well above 0.04 ms/step).
