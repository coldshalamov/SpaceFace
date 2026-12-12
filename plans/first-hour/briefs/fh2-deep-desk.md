# The desk knows a pilot who was still inside

`fh2-deep-desk` · Risk 3 · 90 minutes · Player value 4/5

Act IV, The Deep Reach. Let the pilot solve the same wrong weight they met on release, now with a shipyard's worth of momentum. Preserve the Empire Seed, the three marked Ash Cache objectives, the predated file and all five endings. The mission owner alone advances the beat.

## Build

At the existing desk place the file dated six weeks before Cold Start beside the release docket. Follow with a single fact from the method the player used. Leave room for silence before the current ending actions.

**Files:** `src/story/campaign47a/embodiedDialogue.js`, `src/story/campaign47a/deepReachBriefing.js`, `src/story/endings/finaleContent.js`, `src/ui/endingEpilogue.js`, `test/deep-desk.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-deep-reckoning

## Done in play

Return via each branch. Skip and reopen. The same dated file survives and no ending is accepted on a skip.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
