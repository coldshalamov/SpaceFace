# The rescue machine recognises a different weight

`fh2-release-return` · Risk 3 · 90 minutes · Player value 4/5

Act I, First Shift. Keep Cold Start and Honest Work. An outlaw is given a ship, a job and an implausibly accurate weight slip. Use the existing five beats, no prologue or second quest cursor. A player skipping every line can still finish the shift.

## Build

On the next voluntary Morrow flyby after the cable find, replace one greeting with “Same engine. More passengers.” Keep the momentum rescue and all ordinary timing untouched.

**Files:** `src/data/morrow.js`, `src/systems/morrow.js`, `src/story/campaign47a/storySpine.js`, `test/release-return.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-release-keepsake

## Done in play

Hail before and after the find, then bypass Morrow entirely. No story gate depends on the exchange.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
