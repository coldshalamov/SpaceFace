# A bad early pick need not ruin the run

`fh2-deal-pivot` · Risk 3 · 90 minutes · Player value 5/5

Make the second choice change how the first one plays. Use the seeded hand in RunSession, the existing three slots and run.pilot.nodes. Never condition enemy strength on the hand. Keep the Adventure pilot separate.

## Build

When the build has two combat branches and no evolution in common, draw the wild from branches that bridge either to a named evolution. Preserve one genuinely wild draw on alternating deals. Use held points for parity.

**Files:** `src/systems/runSession.js`, `src/data/pilotTree.js`, `test/deal-pivot.test.mjs` **Lane:** sim

**Depends on:** fh2-content-first-hour-first-hand

## Done in play

Split Ghost and Gunner. Find an eligible bridge with a real partner and check fallback when every bridge is full.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
