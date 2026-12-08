# fh2-feel-swarm-curve-34: The round-5 boss drops a hand with a legendary in it

- **Rebased on b5d7be239e3:** The hand is dealt by _drawPilotCards in src/systems/runSession.js; the forced legendary joins the weighted wild slot there (b5d7be239e3).
- **Player gets:** Beat the first boss and the break deals a hand that carries your first legendary: the first big beat of the hour.
- **Feel / skill / environment:** Feel: a trophy you get to wear. Skill: killing the boss with the room (a thrown rock, a tumbled hull) is the proud way, and the stencil kill word says so. Environment: boss arenas already carry the hazard; the reward answers it.
- **Design call:**
  - After the round-5 boss, the break deals its normal hand(s) with one slot forced to a rare-framed legendary (job 12 rule). The boss line from the arena stays; Kiln adds nothing here.
  - If the player skipped the legendary, it is not carried: the hand is the offer.
- **Build:**
1. runSession.js: boss-clear flag forces a legendary into the wild slot.
2. Test: round 5 boss clear hand has exactly one legendary; no other round before 6 does.
3. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/systems/runSession.js, src/systems/swarmLegendaries.js, test/swarm-hand.test.mjs. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Round 5 boss break. No flag.
- **Check:** node --test test/swarm-hand.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-12
- **Wave:** 3
