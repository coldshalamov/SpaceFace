# fh2-engine-sim-16: The doctrine brain becomes a plain function the core can call

- **Player gets:** Nothing visible; it is the hinge that lets every enemy kind move onto the fast AI core without changing how it fights.
- **Feel / skill / environment:** Feel: same fights. Skill: same telegraphs. Environment: same cover use.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md section 3 "The doctrine call": `CombatDoctrineRuntime.update` (combatDoctrine.js:397-523) does eligibility, target pick (`selectDoctrineTarget` :340), record recreation, self-flag copy, grudge hold, no-target reset, disabled-target egress, pressure break, the per-doctrine update function (:492-519) and egress tracking, then returns `snapshot()`.
  - Split steps 1-7 unchanged into an exported `stepCombatDoctrine(record, { seed, tick, entityId, doctrineId, perception, directive, disabledNonlethalTargetId }) -> record | null`. The class `update` becomes: look up, call the function, store, return `snapshot(...)`. The stack path stays bit-identical (this is a pure refactor), so every replay stays exact.
  - The function reads only `perception.self` and `perception.contacts`; document the exact `self` field list in a header comment (found with `git grep -n "self\." -- src/ai/combatDoctrine.js`) because job 17's `frameFor` fills exactly those. It does not read the class instance, `byEntity`, or `snapshot`.
- **Build:**
1. Extract stepCombatDoctrine; thin class update; export CombatDoctrineId, the update functions and tell constants (they survive stage 5).
2. Test: for 300 random doctrine states the class and the function produce identical records and snapshots.
- **Files:** src/ai/combatDoctrine.js, test/combat-doctrine-pure-step.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing yet (the class is deleted in job 28).
- **Done means on:** On: the stack calls the function through the class today; the core calls it from job 17. No flag, no default-off switch.
- **Check:** node --test test/combat-doctrine-pure-step.test.mjs and the existing combat doctrine tests; npm run -s check:sim and the lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 60 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-16b
- **Wave:** 1
