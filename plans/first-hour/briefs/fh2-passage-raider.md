# A raider killed before the hint still counts

`fh2-passage-raider` · Risk 3 · 90 minutes · Player value 5/5

Make the ordinary five-beat opening survivable as a chain. Use the current onboarding and mission events. A hint may disappear, a mission may not. Keep control live, preserve optional flight and never grant credit for a step the pilot did not do.

## Build

Consume the actual hostile resolution even when the first callout has not closed. Clear obsolete latch prompts on escape and on an early gun kill.

**Files:** `src/systems/onboarding.js`, `src/systems/combatOutcome.js`, `src/onboarding/rescueOpening.js`, `test/passage-raider.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Break the raider before reading its prompt. Fly away on another attempt. Both hand off to docking with accurate text.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
