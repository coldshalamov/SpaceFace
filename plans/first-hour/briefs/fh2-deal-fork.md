# Three different bad ideas on the first deal

`fh2-deal-fork` · Risk 3 · 90 minutes · Player value 5/5

Make the second choice change how the first one plays. Use the seeded hand in RunSession, the existing three slots and run.pilot.nodes. Never condition enemy strength on the hand. Keep the Adventure pilot separate.

## Build

Keep +1 Shot. Draw one legal force primitive from Strong Mind or Knockback and one handling option from Long Reel or Wide Mind. Respect exclusions and refill without replacement. These are earned at the first round break. Leave paid rerolls open to the full pool. A bought zone uses its existing opening bank before combat, with no retrospective boss drops. Keep the ordinary two-hand limit after a resume even when the saved telemetry records a checkpoint purchase.

**Files:** `src/systems/runSession.js`, `test/swarm-first-hand.test.mjs`, `test/swarm-checkpoint-hands.test.mjs`, `scripts/probe-player-build.mjs` **Lane:** sim

**Depends on:** fh2-content-first-hour-first-hand

## Done in play

Clear the opening with guns. A fresh pilot has zero ranks before choosing and exactly one afterward.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
