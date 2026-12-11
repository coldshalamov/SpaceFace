# fh2-perf-classify-2b — the owner walks only its work list, once per tick (slice 2 of fh2-perf-classify-2)

**Lane:** sim. **Budget:** 60 minutes. **Risk tier:** 3.

## What the player gets
Steadier frames in crowded Swarm fights: classification costs time proportional to what changed.

## The work
Following fh2-perf-classify-2a (feeds exist and are verified a superset): 1. replace the per-tick walk over every owner record (`runActivityOwnerPass`) with a visit of the work list only; settled bodies with a future wake are never touched. 2. Catch direct `alive=false` writes at the retire sites plus one sweep of the small active tiers. 3. Run the owner pass at most once per tick, flushing queued mid-tick changes into the single pass before the first consumer. 4. Delete the walk and the verify assertion. Existing tests stay green; margin-retain random walk shows zero divergences. 5. Read `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile` once (the repaired crowd bench): `tacticalAI.classify` should read clearly lower than before. `check:sim:quick` twice, same hash as HEAD.

## Done when
No full record walk remains; tests green; replay equal.
