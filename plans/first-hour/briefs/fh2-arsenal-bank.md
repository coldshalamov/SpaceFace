# Bank fire obeys the same plate you can see

`fh2-arsenal-bank` · Risk 3 · 90 minutes · Player value 4/5

A weapon earns a slot by doing something to the room. Keep the fire compiler, hardpoint size and [R5 firing rules](fh2.refvid.01-gun-reliability.md). Preserve a workable pure-gun build. Every shot that moves mass uses the same impulse path as a throw.

## Build

Take the reflection plane from the hit plate. Preserve remaining travel after contact. Count one surface hit for a corner within tolerance and keep a returning shot dangerous under existing team rules.

**Files:** `src/combat/surfaceReflection.js`, `src/combat/attackPropagation.js`, `src/systems/weapons.js`, `src/data/foundryPlate.js`, `test/arsenal-bank.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Bank off the face, graze the edge and hit a seam. Compare outgoing side to the actual plate normal.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
