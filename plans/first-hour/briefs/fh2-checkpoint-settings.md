# The pilot keeps bindings through a recovery

`fh2-checkpoint-settings` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Respect current device mappings when opening an older world. Migrate legacy power aliases only for missing bindings. Reapply the active context once after the swap.

**Files:** `src/save/profileSettings.js`, `src/save/settingsMigrations.js`, `src/save/saveSystem.js`, `src/core/inputCapture.js`, `test/checkpoint-settings.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Remap Rope, continue an older save and try a custom pad chord. Compare hints and actual commands.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
