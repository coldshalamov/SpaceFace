# Resume with the load on the right end of the rope

`fh2-checkpoint-tow` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Rebind attachments after both physics ids exist. If a referenced disposable body is truly absent, clear its constraint and retain the mission recovery target.

**Files:** `src/save/saveSystem.js`, `src/save/physicsSaveValidation.js`, `src/systems/tetherGameplay.js`, `src/systems/towlineTable.js`, `test/checkpoint-tow.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Save while towing a marked core. Restore velocity, rest length and custody without a snap or ghost constraint.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
