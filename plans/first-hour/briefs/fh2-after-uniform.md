# Fly the first patrol in the uniform that locked you up

`fh2-after-uniform` · Risk 3 · 90 minutes · Player value 3/5

Pay off the chosen ending once in the world. Use existing endingDefs, life ledger, worldAfter and continuation triggers. Respect the actual ending's save and loop semantics. No extra credits, forced replay or replacement ending cursor.

## Build

Replace the first auxiliary watch's routine greeting with a conditional recognition of the expunged docket. Put the existing escort charge on a lane the pilot once ran illicitly.

**Files:** `src/story/endings/worldAfter.js`, `src/systems/endingWorldPresence.js`, `src/systems/postEndingReplay.js`, `src/systems/stationContacts.js`, `test/after-uniform.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Accept A and begin the patrol. A free pilot on the same lane hears no official recognition.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
