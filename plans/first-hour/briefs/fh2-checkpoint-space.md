# Keep flying when storage fills

`fh2-checkpoint-space` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Propagate failed commit to one persistent unsaved-state notice. Keep manual retry available and preserve the prior save. Never print success on encode alone.

**Files:** `src/save/saveBlobStore.js`, `src/save/saveSystem.js`, `src/ui/saveFeedback.js`, `src/ui/screens/saveLoad.js`, `test/checkpoint-space.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Reject the final store transaction, free capacity and retry from flight. Recover the actual latest progress.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
