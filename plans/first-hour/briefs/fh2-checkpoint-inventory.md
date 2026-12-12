# Cargo cannot exist in both the hold and the yard

`fh2-checkpoint-inventory` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Restore reservations by persistent cargo identity after validating the owner. Reconcile legacy manifests against live stacks once. A dropped pod stays in space until physically recovered.

**Files:** `src/systems/cargoCustody.js`, `src/systems/cargoReservations.js`, `src/save/saveSystem.js`, `src/save/migrations.js`, `test/checkpoint-inventory.test.mjs`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Drop one sealed lot, keep another, save and reload. Selling the held lot cannot settle the missing one.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
