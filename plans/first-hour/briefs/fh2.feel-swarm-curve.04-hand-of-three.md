# fh2-feel-swarm-curve-04: The level-up hand: rank-up, partner, wild (DELTA on the landed ranked draft)

- **Player gets:** Each level-up between rounds deals three cards; the first hand always has +1 Shot; the hand reads the ranks you hold.
- **Feel / skill / environment:** Feel: a choice you can say out loud in two seconds. Skill: picks that pair well pay off, and the partner card nudges you toward combinations. Environment: none directly.
- **Already landed (b5d7be239e3):** _drawPilotCards in src/systems/runSession.js, Swarm only: slot 1 is a rank-up of a held ranked card (the held ranked cards that are still eligible, so capped ones fall through), the very first hand (empty pilot.nodes) always carries +1 Shot, the existing CX-144 partner rule fills slot 2 from a partner branch, slot 3 is the wild weighted draw, all on state.rng. EARLY_TELEKINESIS_LEVELS and its telekinesis slot are deleted (Wide Mind and Cold Grip ride the wild slot). Eligibility keeps a ranked card in the pool until its cap in Swarm only. Cards print rank pips (job 05 delta lists what remains).
- **Design call (kept):** partner slot = a card that composes with what you hold most, so combinations are nudged. Re-roll stays 150 scrap. Break rule, exact: picks bank during the fight and deal at the round break, never over a live fight; at most 2 hands per break (the second is drawn after the first pick), surplus levels carry to the next break and none are lost; the break holds until the pick, no timer; default focus on slot 1 so one press continues on keyboard, pad or tap. Round 1: the teach card stays up until the first throw and the hand is dealt only after the round-clear beat (job 30).
- **Still missing (this job builds only this):**
  1. The partner slot reads job 01's partnersOf(most-held ranked card) (Bounce or Pierce for Shot, Knockback for Flame, and so on) before falling back to the branch rule.
  2. Delete pilotPickAtOnce on the sim side: the deal at runSession.js about line 500 (gameplay.pilotPickAtOnce === true) and the key in src/save/profileSettings.js (an unknown settings key needs no migration). The settings toggle and the pilotCards.js reads belong to job 05.
  3. The at-most-2-hands-per-break banking and the break holding for the pick, if the dealing code does not already do so (read _dealPilotHand callers first, then fix only the gap).
  4. Tests in test/swarm-hand.test.mjs: partner slot, cap fall-through, banked picks across breaks, determinism on state.rng, no dealt card ever ineligible. test/swarm-ranked-cards.test.mjs already covers eligibility and the first hand.
- **Build:** items 1 to 4 above. Golden: this job moves Swarm replays; record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/systems/runSession.js, src/save/profileSettings.js, test/swarm-hand.test.mjs. **Lane:** sim
- **Deletes:** pilotPickAtOnce (sim side and setting key).
- **Done means on:** Round 1 ends with a hand of three headed by +1 Shot; the next round starts only after the pick. No flag.
- **Check:** node --test test/swarm-hand.test.mjs test/swarm-ranked-cards.test.mjs test/pilot-tree-no-dead-cards.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01
- **Wave:** 1
