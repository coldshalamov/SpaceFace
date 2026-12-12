# Pick a heavy slow rig or a fast fragile rig for work

`fh2-homestead-rig-build-choice-before-first-cargo` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Workshop jobs offer two named rig builds before acceptance, one lifting heavy loads slowly and one fast with less margin. This is visible in part list and mass before any cargo moves. If chosen rig breaks a coupling, job pauses unpaid until repaired at bench.

**Files:** `src/features/rigWorkshop/parts.js`, `src/features/rigWorkshop/jobs.js`, `src/features/rigWorkshop/runtime.js`, `test/homestead-rig-build-choice-before-first-cargo.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Accept heavy rig job break one coupling deliver nothing confirm paused state then repair coupling and finish for full quote.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
