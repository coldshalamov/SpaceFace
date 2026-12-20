# Parallel shots really fit between the uprights

`fh2-arsenal-fork` · Risk 3 · 90 minutes · Player value 4/5

A weapon earns a slot by doing something to the room. Keep the fire compiler, hardpoint size and [R5 firing rules](fh2.refvid.01-gun-reliability.md). Preserve a workable pure-gun build. Every shot that moves mass uses the same impulse path as a throw.

## Build

Resolve side-by-side offsets in the firing frame. Sweep from the muzzle to each start so an outer bolt cannot appear inside cover. Keep every lane's damage and ownership separate.

**Files:** `src/combat/attackSpec.js`, `src/systems/weapons.js`, `src/combat/attackPropagation.js`, `test/arsenal-fork.test.mjs` **Lane:** sim

**Depends on:** fh2-engine-sim-13

## Done in play

Park beside a wall and fire four abreast. The clipped lane hits the wall while the others continue.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
