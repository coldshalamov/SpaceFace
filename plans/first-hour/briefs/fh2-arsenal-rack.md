# An empty secondary slot stops stealing trigger time

`fh2-arsenal-rack` · Risk 3 · 90 minutes · Player value 4/5

A weapon earns a slot by doing something to the room. Keep the fire compiler, hardpoint size and [R5 firing rules](fh2.refvid.01-gun-reliability.md). Preserve a workable pure-gun build. Every shot that moves mass uses the same impulse path as a throw.

## Build

Select the next valid installed mount in stable firing order. Exclude empty and disabled mounts without spending resources or advancing their cooldown. Preserve player-selected groups.

**Files:** `src/systems/weapons.js`, `src/systems/ships.js`, `src/data/modules.js`, `test/arsenal-rack.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Remove the middle gun, fire alternately and remount. Compare the actual shot sequence to the displayed mounts.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
