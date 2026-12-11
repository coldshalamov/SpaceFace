# fh2-engine-sim-33b — flight allocation remainder (follow-up of fh2-engine-sim-33, landed PARTIAL at 9e0449c028e)

**Lane:** sim. **Budget:** 80 minutes. **Risk tier:** 3.

## What the player gets
Steadier frames in crowded Swarm fights: flight stops allocating per ship per tick. 33 landed the per-craft result record and reaction scratch; this finishes the rest.

## The work
1. RCS and torch profile spread removal: no object spread or fresh profile objects per tick in the propulsion kernel; profiles are read from the catalog by reference.
2. Collision sweep scratch and trig caching in flight (scratch vectors owned by the module, sin and cos computed once per heading per tick).
3. Measure with `.devshots/flight-alloc-profile.mjs` (sampler written by 33's builder) at swarm12 with 40 requested AI ships: flight allocation under 100 KB per tick. Read it once.
4. 47-A replay must stay equal; `check:sim:quick` twice, same hash, through own-tree.
Wired-in: this is the live flight tick every Swarm and Adventure ship runs; delete the allocate-per-call paths.

## Done when
Flight allocation under 100 KB per tick at swarm12 on the sampler; focused propulsion tests green; replay equal.
