# The final throw clears the way back to the desk

`fh2-deep-reckoning` · Risk 3 · 90 minutes · Player value 4/5

Act IV, The Deep Reach. Let the pilot solve the same wrong weight they met on release, now with a shipyard's worth of momentum. Preserve the Empire Seed, the three marked Ash Cache objectives, the predated file and all five endings. The mission owner alone advances the beat.

## Build

On the branch's real terminal contact let the last field release its load along the outgoing bearing. Give steering back immediately. Replace the fight objective with Return to Ash Cache and preserve the used method.

**Files:** `src/systems/missionStoryOps.js`, `src/story/campaign47a/reckoningCallbacks.js`, `src/story/campaign47a/deepReachBriefing.js`, `src/ui/sim/missionNextAction.js`, `test/deep-reckoning.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-deep-blockade, fh2-deep-siege, fh2-deep-evidence

## Done in play

Take a final hit on the completion tick. Recovery returns to the advanced objective without replaying the fight.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
