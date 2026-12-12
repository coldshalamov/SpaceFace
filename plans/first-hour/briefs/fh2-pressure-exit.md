# The final straggler comes to settle up

`fh2-pressure-exit` · Risk 3 · 90 minutes · Player value 5/5

A crest is a whole round where the player's build gets paid off. Keep quotas, free pursuit and fast reloads. Shape difficulty at composition time through approach, sightlines and timing. No hidden mercy, immunity or stat response to rank.

## Build

When quota dispatch is exhausted, let a lone support with no protectee pursue the last known player bearing using its ordinary weapon pass. Retire its empty escort order. Never teleport or auto-kill it.

**Files:** `src/systems/survivalWave.js`, `src/systems/survivalSwarm.js`, `src/ai/swarmSpecialistRuntime.js`, `test/pressure-exit.test.mjs` **Lane:** sim

**Depends on:** fh2-gap-rounds-1-5-table

## Done in play

Break the last escort pair in each order. The survivor makes a visible approach and the round ends only on resolution.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
