# fh2-engine-sim-33c: flight makeResult allocation (follow-up of 33b, landed PARTIAL at e140feb0cc8)

**Lane:** sim. **Budget:** 60 minutes. **Risk tier:** 3.

## What the player gets
Steadier frames in crowded Swarm fights: the flight tick stops allocating a result per ship per step.

## Where 33b stopped
33b retained RCS/torch profiles and sweep vectors and reused heading trig. Its sampler (swarm12, 40 AI, sampled flight-stack allocations) still attributes most of the remaining allocation to `makeResult` in the propulsion kernel, about 305 KB per tick including startup.

## The work
1. Make `makeResult` (and any per-call object/array it builds) write into a per-craft retained record; no fresh object per ship per step.
2. Exclude warm-up and startup from the sampler read so the number is steady-state; read it once.
3. 47-A replay equal: `check:sim:quick` twice, same hash, through own-tree.
Wired-in: the live flightV3 tick. Delete the allocate-per-call path.

## Done when
Steady-state flight allocation under 100 KB per tick at swarm12; propulsion tests green; replay equal.

## Manager note (P3)
Read the sampler once, steady-state only (skip warm-up ticks). Do not chase the number with repeat runs; land the structure with the allocate-per-call path deleted.
