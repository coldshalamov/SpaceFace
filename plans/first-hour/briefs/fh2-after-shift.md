# Your first day back at work has changed

`fh2-after-shift` · Risk 3 · 90 minutes · Player value 3/5

Pay off the chosen ending once in the world. Use existing endingDefs, life ledger, worldAfter and continuation triggers. Respect the actual ending's save and loop semantics. No extra credits, forced replay or replacement ending cursor.

## Build

For the stay ending, let the first working berth remember a concrete earlier delivery or loss. Pick a live route from the existing continuation chain, with a neutral fallback for missing history.

**Files:** `src/story/endings/worldAfter.js`, `src/systems/endingWorldPresence.js`, `src/systems/postEndingReplay.js`, `src/systems/stationContacts.js`, `test/after-shift.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Choose D and return to a known port. The next ordinary offer still works after the special greeting.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
