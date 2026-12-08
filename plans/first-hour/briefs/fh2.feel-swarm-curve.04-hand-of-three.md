# fh2-feel-swarm-curve-04: The level-up hand: three ranked cards, one rank-up, one partner, one wild

- **Player gets:** Each level-up between rounds deals three cards from the primitive table; the first hand always has +1 Shot.
- **Feel / skill / environment:** Feel: a choice you can say out loud in two seconds. Skill: picks that pair well pay off, and the partner card nudges you toward combinations. Environment: none directly; the hand reads the ranks you hold.
- **Design call:**
  - Advisor call 1: "Hand rule: one slot ranks up something you hold, one is a partner, one is wild. The first hand always contains +1 Shot." "Delete the pilotPickAtOnce path."
  - Slot A: rank-up of a held primitive below cap (uniform on state.rng). Slot B: a primitive from partnersOf(the most-held primitive), not held or below cap. Slot C: wild: any unheld primitive, a non-gun, or a pilot-tree remainder card (single rank, keeps capstone evolutions reachable); legendaries join the wild slot in job 12. First hand: A = +1 Shot, B = one other gun, C = one non-gun. Capped slots fall through to wild. Re-roll stays 150 scrap.
  - Break rule, exact: picks bank during the fight and deal at the round break, never over a live fight. At most 2 hands per break (the second is drawn after the first pick); levels beyond that carry to the next break, none are lost. The break holds until the pick; there is no timer. Default focus sits on slot A, so on keyboard, pad or tap one press continues (no run can stall on a phone or pad). Round 1: the existing teach card stays up until the first throw; the hand is dealt only after the round-clear beat (job 30), never while the teach card is showing.
  - The screens half (settings toggle, pilotCards reads) is folded into job 05; this job removes the setting key itself.
- **Build:**
1. Rewrite _drawPilotCards in runSession.js on the table, seeded from state.rng.
2. Delete pilotPickAtOnce from runSession.js and drop the key from src/save/profileSettings.js (an unknown settings key needs no migration). Delete EARLY_TELEKINESIS_LEVELS: Strong Mind is just a card.
3. Banked picks: one draft session per break, max 2 hands.
4. Tests: first hand, slot rules, cap fall-through, banked picks across breaks, determinism on state.rng, no dealt card ever ineligible.
5. Golden: this job moves Swarm replays. Run check:sim and the behaviour lock through own-tree and record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit. This job moves the Swarm replays most.
- **Files:** src/systems/runSession.js, src/save/profileSettings.js, test/swarm-hand.test.mjs. **Lane:** sim
- **Deletes:** pilotPickAtOnce (sim side and setting key) and EARLY_TELEKINESIS_LEVELS.
- **Done means on:** Round 1 ends with a hand of three headed by +1 Shot; the next round starts only after the pick. No flag; wired into the ordinary route.
- **Check:** node --test test/swarm-hand.test.mjs test/pilot-tree-no-dead-cards.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-03
- **Wave:** 1
