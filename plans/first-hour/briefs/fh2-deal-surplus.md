# A big kill pays several choices without a queue of identical hands

`fh2-deal-surplus` · Risk 3 · 90 minutes · Player value 5/5

Make the second choice change how the first one plays. Use the seeded hand in RunSession, the existing three slots and run.pilot.nodes. Never condition enemy strength on the hand. Keep the Adventure pilot separate.

## Build

Resolve surplus level-ups in the same pause, one choice at a time. Recompute the next hand only after applying its predecessor. Keep grip focus clear until release and show remaining choices in the same header.

**Files:** `src/systems/runSession.js`, `src/core/runState.js`, `src/ui/pilotCards.js`, `test/deal-surplus.test.mjs` **Lane:** sim

**Depends on:** fh2-content-first-hour-first-hand

## Done in play

Earn two levels off one payout. Hold confirm through the first pick and verify the second is still yours to choose.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
