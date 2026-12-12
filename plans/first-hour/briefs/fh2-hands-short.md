# A tap shorter than a sim step still throws

`fh2-hands-short` · Risk 3 · 90 minutes · Player value 5/5

Controls must survive an ordinary dogfight and the trip back through a menu. Use existing bound actions and their context owner on keyboard, mouse, controller and touch. Consume each intent once in the fixed simulation step. Exercise the actual device adapter.

## Build

Preserve ordered press and release within a sample. Separate a tap on a held load from a fresh latch so a quick release cannot immediately attach again.

**Files:** `src/systems/inputEdgeBuffer.js`, `src/core/inputCommandSnapshot.js`, `src/systems/masslineInputGrammar.js`, `src/systems/tetherGameplay.js`, `test/hands-short.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Send both edges during slow time. Compare with two separate ticks for one release and no sticky hold.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
