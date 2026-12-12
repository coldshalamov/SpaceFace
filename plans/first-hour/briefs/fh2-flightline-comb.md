# Wasps fly a comb you can break

`fh2-flightline-comb` · Risk 3 · 90 minutes · Player value 5/5

Recognise the threat by its approach and the mistake it makes. Stay in the existing pack records and motor. No per-unit world query, extra director, new random stream or extra spawns. Protect mission, singer, boss and elite routing.

## Build

When a flight acquires its first ingress, assign alternating offsets along the normal of the approach in stable formation order. At commit, keep the opening wide enough for a thrown hull to travel down the row. Release slots at breakaway. A lost member leaves a gap until the next approach.

**Files:** `src/data/aiBehaviours.js`, `src/ai/core/brain.js`, `src/ai/core/steer.js`, `test/flightline-comb.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Take out the middle Wasp during flare. The gap stays open through the pass and a pilot can slip through or shoot down the row.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
