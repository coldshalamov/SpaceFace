# A restored job points at something the pilot can find

`fh2-checkpoint-resume` · Risk 3 · 90 minutes · Player value 5/5

A player can leave in the middle of work and come back to the same problem. Use the current save sections, generation store and restore barrier. Keep the previous committed generation until the new payload is readable. Preserve legacy slots and explicit settings.

## Build

Rebuild objective references after sector and station restoration from stable authored ids. Repost a recoverable missing objective through its existing worksite owner. Skip resolved legs.

**Files:** `src/systems/missionStoryOps.js`, `src/systems/missionObjectiveOps.js`, `src/systems/missionSpawningOps.js`, `src/save/catalogStationRestore.js`, `test/checkpoint-resume.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Restore a remote job, return to the site and resolve it. No duplicate worksite, missing marker or manual abandon required.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
