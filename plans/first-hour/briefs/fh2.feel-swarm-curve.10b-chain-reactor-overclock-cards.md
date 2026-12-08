# fh2-feel-swarm-curve-10b: Chain reactor and Overclock become cards with their own rules

- **Rebased on b5d7be239e3:** The table home is src/data/swarmRanks.js, not swarmPrimitives.js. A single-rank card is an ordinary Pilot Tree card in the wild slot (src/data/pilotTree.js, swarmOnly like the ranked ones) and the consumer reads swarmRunRank(run, id) from swarmRanks.js; the perk consumer rules in src/systems/swarmElites.js move onto it. SWARM_PERKS_REACH_RUN is already deleted (b5d7be239e3), so no perk reaches a run today and these two cards are the first time those rules apply.
- **Player gets:** Chain Reactor (kills chain into the next nearest hull) and Overclock (a burst of rate and heat tolerance) appear as wild-slot cards.
- **Feel / skill / environment:** Feel: two odd, loud picks that bend a build. Skill: knowing when to take a wild card instead of a rank. Environment: Chain Reactor loves a packed room.
- **Design call:**
  - Both are wild-slot singles in the table (rank 1 only, no partners). They move the existing perk consumer rules in swarmElites.js onto the the pilot node counts record. This is a design edit by a sim builder, never a bulk delete; job 10 deletes the old perk code afterward.
- **Build:**
1. Add chain_reactor and overclock rows to swarmRanks.js with their one rule each; point the swarmElites.js consumers at swarmRunRank.
2. Rewrite test/swarm-perk-consumers.test.mjs to assert the cards.
3. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmRanks.js, src/systems/swarmElites.js, test/swarm-perk-consumers.test.mjs. **Lane:** sim
- **Deletes:** The perk-driven consumer reads.
- **Done means on:** Both cards can appear in the hand. No flag.
- **Check:** node --test test/swarm-perk-consumers.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-06
- **Wave:** 2
