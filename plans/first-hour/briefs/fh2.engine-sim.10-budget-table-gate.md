# fh2-engine-sim-10: A sim that allocates or walks more fails the check the moment it lands

- **Player gets:** Nothing visible; every speed-up in this plan keeps its gain because a regression of 25% in any system stops the change.
- **Feel / skill / environment:** Feel: smoothness is protected, not hoped for. Skill: none. Environment: none.
- **Design call:**
  - Absorbs engine.budget-table, rebuilt on deterministic counters because a wall-time gate with +-20% machine noise fails honest changes and invites re-runs (critic, accepted). The exit-code gate is counters from `bench-sim-fight --profile` on the production-shaped bench of job 05: allocated bytes per tick (heapUsed delta over 60-tick windows run with --expose-gc and a large semi-space so no scavenge lands inside a window), entity-list walks per tick (a counter in entityQuery behind the profile gate), systems stepped per tick, AI think count per tick, and `projectile:hit` events per tick. Each row is checked in `design/program/engine/budget.json` per scene (swarm6, swarm12, adventure and the god-load scene of job 09) with allowed = recorded x 1.10 (counters are exact, so the margin is tight); rows a job lowers are re-baselined DOWN in that job's commit and raising a row needs the lead.
  - Millisecond means and p95 per system are printed as advisory rows only and never set the exit code; the lead reads them once per landed batch. The allocated-bytes row also gives the 2.0 MB per tick and the GC pauses a standing owner; the fixes live in jobs 01, 02, 03, 04, 07 and 34 and in fh2-engine-render-sim-garbage.
  - It runs headless in seconds on any machine, with no VM and no game boot; the baseline is the first run after job 05 lands.
  - Rejected from the critic list: a separate allocation-pooling job, because the largest allocators are already owned by the jobs above and "find the top allocators" is investigation, not construction.
- **Build:**
1. Write budget-check.mjs (the comparator takes a bench JSON so it tests without a boot), add the counters to the bench output, and record the baseline JSON from the first run through game-lock.
2. Test the comparator on synthetic bench outputs (within, over, missing row).
- **Files:** scripts/engine/budget-check.mjs (new), design/program/engine/budget.json (new), test/budget-check.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** The lead runs it once per landed batch; failing it blocks the batch. No flag, no default-off switch.
- **Check:** node --test test/budget-check.test.mjs; one run of the script through game-lock, on any machine. Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-05
- **Wave:** 1

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** p99 and max step rows and the hard allocation ceilings move to fh2-perf-p99-gate; this job stays counter-based.
- **Depends on (current):** fh2-engine-sim-05

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `npm run -s check:sim-budget`
- Before number (source): Counters at HEAD.
- Target: Green.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 70 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
