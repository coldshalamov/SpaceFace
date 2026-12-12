# Take the Tidal Engine for a ride

`fh2-orbit-tow` · Risk 3 · 90 minutes · Player value 4/5

Lagrange is billiards on a bent table. Use the authored gravity core, rim and jump runways. Each change must affect motion before any text changes. Loose stock rests until touched. Preserve free flight outside the field.

## Build

After the first reversal, expose a drifting counterweight. Tow across the old axis while the Engine commits to the new one to send the weight through its intake.

**Files:** `src/systems/lagrangeCrucible.js`, `src/systems/swarmBossTricks.js`, `src/data/swarmBossTricks.js`, `test/orbit-tow.test.mjs` **Lane:** sim

**Depends on:** fh2-feel-swarm-curve-23

## Done in play

Miss and recover on the next cycle. The counterweight remains a real body and no second core appears.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
