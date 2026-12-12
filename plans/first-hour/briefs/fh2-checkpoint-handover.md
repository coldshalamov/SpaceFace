# A late autosave cannot take over a new career

`fh2-checkpoint-handover` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Associate every pending write with slot and session at capture. Discard stale pointer updates after a New Game or manual load. Leave unrelated slots untouched.

**Files:** `src/save/saveWorker.js`, `src/save/saveSystem.js`, `src/save/saveStoreGeneration.js`, `test/checkpoint-handover.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Finish an old write after starting a new file. Neither career changes identity.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
