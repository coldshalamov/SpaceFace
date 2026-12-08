# fh2-content-first-hour-first-hand: A zero-kill round 1 still pays your first hand, and the break waits for you

- **Player gets:** Round 1 ends, the break holds until you pick, and the first hand has +1 Shot in it every time, even if you only dodged.
- **Feel / skill / environment:** Feel: the first power is a gift you choose, not a timer you lose. Skill: none to earn it; mastery starts after. Environment: the breath between rounds is yours.
- **Design call:** This is the unique delta over `fh2-feel-swarm-curve-04-hand-of-three`, which owns the hand engine, the forced +1 Shot in the first hand (already in `runSession.js` near line 978) and the `pilotPickAtOnce` setting deletes (`pilotCards.js`, `settings.js`, `profileSettings.js`, plus the pinning tests `ovh-01a2-pilot-route`, `ovh-01b-level-up-cards`, `w2a-profile-settings-roundtrip`: all move to `.04`). Here: (1) the round-1 clear XP floor. Read `swarmRewards` first: a wave clear pays 64 + 14 x wave, and level 2 arrives about 25 s into round 1 from kills. So no new constant: the test only proves that a zero-kill round-1 clear still reaches level 2 through the clear payout, else add `ROUND1_CLEAR_FLOOR` to `runState.js` as one named constant. (2) The break waits for the pick: `SWARM_BREATH_TICKS` (240) stays as the minimum, there is no timer; a banked second pick deals a second hand after the first is resolved.
- **Build:** 1. Read the clear payout; add the floor constant only if a zero-kill clear lands below level 2. 2. Make the round-advance gate in `runSession.js` wait on "no hand open and no banked pick". 3. Test.
- **Files:** `src/core/runState.js`, `src/systems/runSession.js` (shared dirty file: commit only your hunks), `test/swarm-first-hand.test.mjs`. **Lane:** sim
- **Deletes:** any timer that auto-advances past an open hand.
- **Done means on:** Swarm round 1 on the ordinary route.
- **Check:** `node --test test/swarm-first-hand.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01, fh2-feel-swarm-curve-04
- **Wave:** 1
