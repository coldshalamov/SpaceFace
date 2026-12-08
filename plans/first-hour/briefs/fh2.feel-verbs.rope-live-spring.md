# fh2-feel-verbs-rope-live-spring: The rope keeps its spring when the hitch retargets

- **Player gets:** Roping a second rock mid-swing no longer drops the rope onto a stiff old solver; the second catch feels like the first.
- **Feel / skill / environment:** Feel: consistent tension, the whip stays a whip. Skill: chaining catches (rope, release, rope the next) is the core mastery loop and must feel identical each time. Environment: any body is ropeable; mass decides who moves (R12).
- **Design call:** Built-but-off row 17. Today four places still produce `spring: { mode: 'legacy_rope' }`: `src/systems/reactiveMatter.js:452` (the player's Line on retarget), `src/matter/reactive/liveSession.js:103`, `src/combat/attachments.js:1373` (`if (reelRevision <= 0) return { mode: 'legacy_rope' }`) and the mode itself in `src/core/sg02DynamicBodyOwner.js` (~5816 normalisation, ~5831 predicate, plus the legacy branches the predicate guards: re-grep for the exact lines, the old numbers in earlier notes are stale). All four produce the live spring the first catch uses (one shared options function). The job is done when `git grep legacy_rope -- src` returns nothing. Judged "plays the same" plus the retarget case now matches the first catch. Re-record only the goldens that move, name them in the report; if more than three move, stop and report instead of widening.
- **Build:**
  1. Extract the first-catch spring options into one function used by every path (reactiveMatter, liveSession, attachments).
  2. Delete the `legacy_rope` mode and its branches in `sg02DynamicBodyOwner.js`, and any test that pins them (rewrite with the new rule in its message).
  3. Test `test/rope-retarget-spring.test.mjs`: a retarget produces the same spring options as the first catch.
  4. `npm run -s check:sim` and the behaviour lock in a private dir (`--dir=.devshots/lock/<job>`); copy only changed goldens, after checking `git log -1 -- design/program/engine/replays` has not moved.
- **Files:** src/systems/reactiveMatter.js, src/matter/reactive/liveSession.js, src/combat/attachments.js, src/core/sg02DynamicBodyOwner.js, test/rope-retarget-spring.test.mjs (new). **Lane:** sim
- **Deletes:** The `legacy_rope` spring mode and every branch of it.
- **Done means on:** Rope a rock, then rope another while holding F. Lands switched on, no flag.
- **Check:** node --test test/rope-retarget-spring.test.mjs; git grep legacy_rope -- src (must be empty); npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check
- **Budget:** 60
- **Seat:** lane
- **Depends on:** none
- **Wave:** 1

Absorbs `fh2-content-first-hour-tow-keeps-tether` (same fix, issue #17: the hitch retarget keeps the real tether). Its test file `test/tow-keeps-tether.test.mjs` is part of this job; its brief is deleted.
