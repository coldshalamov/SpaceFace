# A skipped conversation cannot swallow the starter job

`fh2-passage-ticket` · Risk 3 · 90 minutes · Player value 5/5

Make the ordinary five-beat opening survivable as a chain. Use the current onboarding and mission events. A hint may disappear, a mission may not. Keep control live, preserve optional flight and never grant credit for a step the pilot did not do.

## Build

Expose the chosen hull's existing ticket in the same berth after dismissal. Treat only an accepted mission as active and consume the offer on settlement.

**Files:** `src/systems/onboarding.js`, `src/missions/starterWorkday.js`, `src/systems/missionBoardOps.js`, `src/ui/station/starterWorkdayConversation.js`, `test/passage-ticket.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Close the first conversation, undock and return. Take the ticket from the board and complete it once.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
