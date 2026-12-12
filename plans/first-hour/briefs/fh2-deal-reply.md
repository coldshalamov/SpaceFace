# The second hand remembers the first punch

`fh2-deal-reply` · Risk 3 · 90 minutes · Player value 5/5

Make the second choice change how the first one plays. Use the seeded hand in RunSession, the existing three slots and run.pilot.nodes. Never condition enemy strength on the hand. Keep the Adventure pilot separate.

## Build

Bias the partner slot toward a change of trajectory. Pair parallel fire with a bank or penetration, a force pick with reach or extra grip. Draw eligible candidates through the existing branch weights. Keep rank and wild independent.

**Files:** `src/systems/runSession.js`, `src/data/pilotTree.js`, `test/deal-reply.test.mjs` **Lane:** sim

**Depends on:** fh2-content-first-hour-first-hand, fh2-deal-fork

## Done in play

Take the three opening routes on a fixed seed. Compare offers, then replay the same choice. No duplicate card or guaranteed win.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
