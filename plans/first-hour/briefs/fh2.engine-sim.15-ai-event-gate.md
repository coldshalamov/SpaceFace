# fh2-engine-sim-15 · Keep the pack fighting during performance work

The pilot needs a readable approach, a warning before a dangerous pass, a chance to dodge and a visible exit. Keep the warning and immediate evasive controls live on every simulation step. The AI planner may distribute decisions across the wing.

## Compare the same fight

Use the existing behaviour-lock record or check that the batch already needs. Append `--ai-report=.devshots/pack-before.json` on the reference and `--ai-report=.devshots/pack-after.json --ai-reference=.devshots/pack-before.json` on the change. Both runs include `--only=swarm-r1,swarm-r2,swarm-r3,swarm-r4,swarm-r12-tape` or a larger set containing those cases. Use at most two jobs on the shared Intel host. This uses the actual combat bus, counts warnings, phases and retreats, sums applied player damage and records the first clear tick. It adds no extra run and never updates a reference on failure.

A simulation port should stay within 25% on matching encounters. A missing arm or a lost clear fails. For an intentional new encounter, keep the old result, explain the change and set a fresh matched reference for the next performance pass. The pre-1365 snapshots have different rosters and attacks. R2 alone changed from 7 phase events to 82. Comparing every subsequent edit against that fight would reward deleting the new behavior.

## Cost

The existing `bench-sim-fight.mjs --scene=swarm12 --profile` reports the pack cost per ship-step, peak roster, exclusions, hazard queries, decision count and request allocations. Append `--ai-profile=<bench JSON>` to the same lock command for the 35 µs target. The 220-step Intel sample at 344ce9fe02f measured 67.61 µs per ship, with 33 admitted and four mine layers and three champions outside the pack at peak. This is an unresolved cost. Preserve the checks when moving their decisions.

Tool-only changes use `node --test test/ai-event-gate.test.mjs`. Simulation changes use the matching flight checks once per batch.
