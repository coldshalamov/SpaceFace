# Make a missed Wasp pass a stealable mistake

`fh2-flightline-overshoot` · Risk 3 · 90 minutes · Player value 5/5

Recognise the threat by its approach and the mistake it makes. Stay in the existing pack records and motor. No per-unit world query, extra director, new random stream or extra spawns. Protect mission, singer, boss and elite routing.

## Build

Hold the original exit bearing for the first third of recovery after a missed gun pass. Bank away from the last player position, leaving the tail available to catch. Use the normal obstacle escape and end on a physical hit or tow.

**Files:** `src/ai/core/brain.js`, `src/ai/core/motor.js`, `src/data/aiBehaviours.js`, `test/flightline-overshoot.test.mjs` **Lane:** sim

**Depends on:** fh2-flightline-comb

## Done in play

A late sidestep leaves a visible tail crossing the reticle. A successful catch wins over recovery steering.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
