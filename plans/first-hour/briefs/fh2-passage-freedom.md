# Completing paid work leaves the ship free to roam

`fh2-passage-freedom` · Risk 3 · 90 minutes · Player value 5/5

Make the ordinary five-beat opening survivable as a chain. Use the current onboarding and mission events. A hint may disappear, a mission may not. Keep control live, preserve optional flight and never grant credit for a step the pilot did not do.

## Build

End the tutorial objective on real settlement. Surface the next story lead in the log beside optional work. Clear temporary training protections, prompts and stale locks together.

**Files:** `src/systems/onboarding.js`, `src/systems/missions.js`, `src/missions/starterWorkday.js`, `src/ui/sim/missionNextAction.js`, `test/passage-freedom.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Finish, buy a fitting and take an unrelated contract. The story remains resumable and the dock tutor stays gone.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
