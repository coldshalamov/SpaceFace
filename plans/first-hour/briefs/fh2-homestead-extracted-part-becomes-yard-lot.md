# A pulled ship part arrives at the yard with its lien history

`fh2-homestead-extracted-part-becomes-yard-lot` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

An extracted ship module arrives at the breaking yard as one sealed lot with owner lien history attached visibly. This favors lawful title clearance before full resale value is available. If title is disputed, hold the lot at receiver and block delivery payment until clearance resolves.

**Files:** `src/shipjack/yardOperations.js`, `src/shipjack/componentProvenance.js`, `src/features/shipbreakingYard/runtime.js`, `src/ui/shipLedgerPanel.js`, `test/homestead-extracted-part-becomes-yard-lot.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Extract a lien marked module deliver it to yard receiver and confirm payment stays held until title is settled once.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
