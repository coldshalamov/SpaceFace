# Continue opens the slot the player just saw

`fh2-checkpoint-identity` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Bind metadata, preview and load to one committed generation. Resolve a failed latest write to the same previous generation in both entry points and explain the fallback.

**Files:** `src/save/saveSlotIdentity.js`, `src/save/saveStoreGeneration.js`, `src/save/saveSystem.js`, `src/ui/screens/saveLoad.js`, `test/checkpoint-identity.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Interrupt the last write and compare Continue with explicit Load on that berth.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
