# fh2-engine-sim-11a: a bolt's flight state lives in the store columns (slice 1 of the projectile store; bolts stay entities)

**Lane:** sim. **Budget:** 70 minutes. **Risk tier:** 3.

## What the player gets
No visible change. Every plain bolt's position and velocity are kept in one persistent set of columns, and the flight kernel flies those columns in place with no per-step copy in or out. This removes the per-bolt `_ghost` object and the two copy loops in `flyProjectiles`, and is the base for the later slices that drop the per-bolt entity.

## The work (ordinary route, every Swarm and Adventure tick)
1. New `src/core/projectileStore.js`: typed columns x, z, vx, vz, rot (capacity 1024; the lane core fly columns are views onto it when the core is present, else JS Float64Arrays), a free list with lowest-slot-first reuse (deterministic order), and `alloc(entity)`, `free(slot)`.
2. `flyProjectiles` in `src/core/projectileFlight.js`: a bolt entity gets `e._slot` (replacing `e._ghost`) when it first flies; the commands, continuations and missile velocity rewrite write straight into the store columns; `flyBatch`/`lane.run` runs over slot ranges in place. Delete the `batch` array copy loops and the `_ghost` object. Slots are freed when the entity dies.
3. All existing bolt behaviour (impulses, bounce continuation, missile steering, resync when a gameplay move displaces the entity) stays exactly as it is; this is a data-layout change only.
4. Tests: determinism over 10,000 alloc/free cycles; the same 200 bolts end bit-identical (positions after 60 ticks) to the pre-change recorded values captured by running the old path once before you edit (store the numbers in the test as a fixture). `check:sim:quick` twice, same hash as before (replay equal is expected, since data layout only).
Wired-in: the live physics post phase. No flag, no second path.
