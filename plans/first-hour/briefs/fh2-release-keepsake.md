# The pilot takes a piece of dead ship home

`fh2-release-keepsake` · Risk 3 · 90 minutes · Player value 4/5

Act I, First Shift. Keep Cold Start and Honest Work. An outlaw is given a ship, a job and an implausibly accurate weight slip. Use the existing five beats, no prologue or second quest cursor. A player skipping every line can still finish the shift.

## Build

On settlement identify a sliver of recovered cable on the existing receipt. Recover it from the strainer on the destructive route. It explains the later gift without becoming a discardable quest blocker.

**Files:** `src/missions/furnaceWorksiteRuntime.js`, `src/story/campaign47a/campaignReceipts.js`, `src/systems/missionStoryOps.js`, `src/systems/alienEcology.js`, `test/release-keepsake.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-release-furnace

## Done in play

Settle both work orders and reload. One piece of evidence survives and the hold has no duplicate cargo.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
