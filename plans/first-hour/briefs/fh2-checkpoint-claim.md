# An episode pays once through death and Continue

`fh2-checkpoint-claim` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Commit clearedAt and entitlement alongside the reward mutation. Rebuild pending collection from that record where inventory was full. Never reissue an already claimed item.

**Files:** `src/systems/adventureEpisodes.js`, `src/systems/missions.js`, `src/data/firstHourProfileKeys.js`, `src/save/saveSystem.js`, `test/checkpoint-claim.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Clear with a full hold, dock, restore before collection and restore again after. Reconcile item count and credits.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
