# fh2-engine-sim-49b — a wreck pile-up scene and a bench trigger that really sees the burst (follow-up of fh2-engine-sim-49, landed PARTIAL)

**Lane:** sim. **Budget:** 60 minutes. **Risk tier:** 2.

## What the player gets
Confidence, not a feature: the capped impact fan-out (per-cell folding of wreck chip sprays, gameplay receipts untouched) is shown working on a real 60-chip pile-up, with a number.

## The work
1. Add a named scene to `scripts/engine/world-stills.mjs` (or the bench fixture list) that drops a 60-chip wreck pile-up on the live aftermath systems, and shoot it with the existing still tool; open the PNG and check chips read as a spray, not a gap.
2. Fix the bench-sim-fight mass-death and wave-arrival triggers that report `no-active-run` (the player dies or the run ends before the burst), so `node scripts/bench-sim-fight.mjs --scene=swarm6 --profile` measures worldStep over a real burst; read it once and record steps over 33 ms (was 171/3600 with no active burst).
3. Note any digest outside the 25% band for the lead; do not tune.
