# A mine becomes a risky piece of ammunition

`fh2-arsenal-blast` · Risk 3 · 90 minutes · Player value 4/5

A weapon earns a slot by doing something to the room. Keep the fire compiler, hardpoint size and [R5 firing rules](fh2.refvid.01-gun-reliability.md). Preserve a workable pure-gun build. Every shot that moves mass uses the same impulse path as a throw.

## Build

Allow the ordinary catch and redirect path on loose armed mines while their fuse continues. Contact or expiry consumes it exactly once. Handling a mine never makes the pilot immune.

**Files:** `src/systems/mines.js`, `src/systems/telekinesis.js`, `src/systems/masslineImpacts.js`, `test/arsenal-blast.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Throw a live mine through a pack and hold a second too long. Two explosions, with proper threat and owner.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
