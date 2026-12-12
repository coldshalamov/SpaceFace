# Carry freight with your own name missing

`fh2-after-silence` · Risk 3 · 90 minutes · Player value 3/5

Pay off the chosen ending once in the world. Use existing endingDefs, life ledger, worldAfter and continuation triggers. Respect the actual ending's save and loop semantics. No extra credits, forced replay or replacement ending cursor.

## Build

Give the first Quiet assignment a redacted public manifest while preserving real ownership and payment in the ledger. Make its clearance audible as a missing callsign in the usual handoff.

**Files:** `src/story/endings/worldAfter.js`, `src/systems/endingWorldPresence.js`, `src/systems/postEndingReplay.js`, `src/data/postEndingReplayChains.js`, `test/after-silence.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Accept B, deliver and reload. Public identity is veiled, money and custody are traceable.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
