# fh2-content-first-hour-first-hand: A zero-kill round 1 still pays your first hand, and the break waits for you

- **Player gets:** Round 1 ends, the break holds until you pick, and the first hand has +1 Shot in it every time, even if you only dodged.
- **Feel / skill / environment:** Feel: the first power is a gift you choose, not a timer you lose. Skill: none to earn it; mastery starts after. Environment: the breath between rounds is yours.
- **Design call:** Unique delta over `fh2-feel-swarm-curve-04-hand-of-three`, which owns the hand engine, the forced +1 Shot in the first hand and the `pilotPickAtOnce` deletes. Here, two calls. (1) Always add `ROUND1_CLEAR_FLOOR_XP = runXpForLevel(2)` (24 today) to `runState.js`, and the round-1 clear award is `max(award, ROUND1_CLEAR_FLOOR_XP)`; a zero-kill round-1 clear therefore always reaches level 2 even if `curve-01` retunes the curve, and the test asserts `runLevelForXp(floor) >= 2` and a zero-kill clear lands at level 2 or more. (2) The break waits for the pick: `SWARM_BREATH_TICKS` (240) stays as the minimum, no timer advances past an open hand; a banked second pick deals a second hand after the first resolves. `runSession.js` is also edited by curve-01, 04, 19 and 34; this job depends on 01, 04 and 19 and commits only its hunks, and 34 lands after it.
- **Build:**
  1. Add `ROUND1_CLEAR_FLOOR_XP` in `runState.js` and apply it at the round-1 clear award site.
  2. Make the round-advance gate in `runSession.js` wait on "no hand open and no banked pick" and delete any timer that advances past an open hand.
  3. Test: zero-kill round-1 clear reaches level 2; the next round does not arm while a hand is open; a banked pick deals its hand before the next round arms.
- **Files:** `src/core/runState.js`, `src/systems/runSession.js`, `test/swarm-first-hand.test.mjs`. **Lane:** sim
- **Deletes:** any timer that auto-advances past an open hand.
- **Done means on:** Swarm round 1 on the ordinary route.
- **Check:** `node --test test/swarm-first-hand.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01, fh2-feel-swarm-curve-04, fh2-feel-swarm-curve-19
- **Wave:** 1
