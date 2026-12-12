# A derelict flinches before the furnace takes it

`fh2-release-furnace` · Risk 3 · 90 minutes · Player value 4/5

Act I, First Shift. Keep Cold Start and Honest Work. An outlaw is given a ship, a job and an implausibly accurate weight slip. Use the existing five beats, no prologue or second quest cursor. A player skipping every line can still finish the shift.

## Build

Use a real heating event on the infested dead hauler to wake its existing false cable. A scan exposes the alien tissue. Feeding the hulk first still closes the job by the furnace-first route.

**Files:** `src/missions/furnaceWorksiteRuntime.js`, `src/systems/alienEcology.js`, `src/systems/missionStoryOps.js`, `src/story/campaign47a/embodiedDialogue.js`, `test/release-furnace.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Scan before intake and skip the scan on a second shift. Only the observed fact enters the log.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
