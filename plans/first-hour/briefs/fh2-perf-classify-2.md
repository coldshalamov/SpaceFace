# fh2-perf-classify-2 — the incremental activity owner stops walking every record each tick (follow-up of fh2-perf-classify, landed PARTIAL at d80092cf00f and 1d767a20b4d)

**Lane:** sim. **Budget:** 80 minutes. **Risk tier:** 3.

## What the player gets
Steadier frames in crowded Swarm fights: classification costs time proportional to what changed, not to how many bodies exist.

## Where the first job stopped
The owner in src/world/activityRuntime.js now updates on spawn, retire, type change, pin and wake, with a settle proof for bodies that stay in their class. A read-only refutation found `runActivityOwnerPass` (about line 3132, called from about line 3338) still walks every owner record each new tick for liveness, movement and wake checks, and can run more than once per tick after queued mid-tick changes. Ember's one bench read on a loaded machine: `tacticalAI.classify` 0.717 ms mean against the brief's 0.52 ms source figure (target 0.1).

## The work
1. Make the per-tick walk visit only a work list: bodies whose wake time is due (a min-heap or tick-bucket of wake ticks), bodies that crossed a coarse movement cell (the physics step already knows which bodies moved cells; publish those ids), and queued events. Settled bodies with a future wake are never touched.
2. Direct `alive=false` writes: catch them at the retire sites that remain (kill, remove) and with one sweep of the small active tiers only, not every record.
3. Run the owner pass at most once per tick (batch queued mid-tick changes into the single pass, flushing before the first consumer).
4. Delete the walk it replaces. Keep the existing tests (they pin the same behaviour); the margin-retain random walk under SF_CLASSIFY_VERIFY=1 must still show zero divergences.
5. Read `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile` once; `tacticalAI.classify` should drop clearly below 0.5 ms. Replays must stay equal.

## Wired-in
Same live entry every system calls (`ensureActivityClassified`). No flag.

## Changed approach (12-11 P2)
First terra run stopped with no code: the spatial hash detects cell changes internally but does not publish them to the classifier, and the tests require direct position and wake-field mutations and same-tick admissions to stay visible. Split into two jobs: fh2-perf-classify-2a (publish the feeds, owner consumes them, no walk removed yet) and fh2-perf-classify-2b (replace the record walk and run the owner once per tick).
