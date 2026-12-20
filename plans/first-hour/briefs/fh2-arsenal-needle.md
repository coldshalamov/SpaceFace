# Shoot the gap between cargo and captor

`fh2-arsenal-needle` · Risk 3 · 90 minutes · Player value 4/5

A weapon earns a slot by doing something to the room. Keep the fire compiler, hardpoint size and [R5 firing rules](fh2.refvid.01-gun-reliability.md). Preserve a workable pure-gun build. Every shot that moves mass uses the same impulse path as a throw.

## Build

Keep penetration on the actual flight line with ordered exit and re-entry. Ignore an already crossed hull until clear. Stop on a real bulkhead even with remaining pierce.

**Files:** `src/combat/attackPropagation.js`, `src/combat/attackHit.js`, `src/systems/weapons.js`, `src/data/weapons.js`, `test/arsenal-needle.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Line up two escorts beside a sealed pod. A clean shot misses the cargo, a bad angle damages it.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
