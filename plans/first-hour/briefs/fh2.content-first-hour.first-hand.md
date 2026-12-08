# fh2-content-first-hour-first-hand: A zero-kill round 1 still pays your first hand, and the break waits for you (DELTA on the landed ranked draft)

- **Player gets:** Round 1 ends, the break holds until you pick, and the first hand has +1 Shot in it every time, even if you only dodged.
- **Feel / skill / environment:** Feel: the first power is a gift you choose, not a timer you lose. Skill: none to earn it; mastery starts after. Environment: the breath between rounds is yours.
- **Already landed (b5d7be239e3):** _drawPilotCards in src/systems/runSession.js always puts +1 Shot in the very first hand (empty pilot.nodes) in Swarm. The forced first hand and the deletion of the early-telekinesis slot are done; do not touch them.
- **Design call (kept):** two calls. (1) Add ROUND1_CLEAR_FLOOR_XP = runXpForLevel(2) (24 today) to src/core/runState.js; the round-1 clear award is max(award, ROUND1_CLEAR_FLOOR_XP), so a zero-kill round-1 clear always reaches level 2 even after job 19 swaps the XP table; the test asserts runLevelForXp(floor) >= 2 and that a zero-kill clear lands at level 2 or more. (2) The break waits for the pick: SWARM_BREATH_TICKS (240, src/data/swarmMode.js) stays as the minimum; no timer advances past an open hand; a banked second pick deals a second hand after the first resolves. runSession.js is also edited by jobs 04, 19 and 34; commit only your hunks.
- **Build:**
  1. ROUND1_CLEAR_FLOOR_XP in runState.js, applied at the round-1 clear award site.
  2. The round-advance gate in runSession.js waits on "no hand open and no banked pick"; delete any timer that advances past an open hand (check that job 04 has not already done this).
  3. Test (test/swarm-first-hand.test.mjs): a zero-kill round-1 clear reaches level 2 and its first hand holds +1 Shot; the next round does not arm while a hand is open; a banked pick deals its hand before the next round arms.
- **Files:** src/core/runState.js, src/systems/runSession.js, test/swarm-first-hand.test.mjs. **Lane:** sim
- **Deletes:** any timer that auto-advances past an open hand.
- **Done means on:** Swarm round 1 on the ordinary route.
- **Check:** node --test test/swarm-first-hand.test.mjs test/swarm-ranked-cards.test.mjs; npm run -s check:sim.
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-04, fh2-feel-swarm-curve-19
- **Wave:** 1
