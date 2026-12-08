# fh2-feel-swarm-curve-26: Rank cap to five (REBASED on the landed ranked draft)

- **Player gets:** Every ranked card except +1 Shot can reach rank 5, so a long run climbs further toward god.
- **Feel / skill / environment:** Feel: more to chase. Skill: deeper builds. Environment: ranks 4 and 5 are budgeted once the projectile cap and the XP ramp are in.
- **Rebased on b5d7be239e3:** there is no swarmPrimitives.js. The cap is SWARM_RANK_MAX = 3 in src/data/swarmRanks.js, and +1 Shot has its own smaller cap SWARM_RANK_SHOT_MAX = 2 (three bolts abreast; rank 3 tripled kills in the bench and cost 10 ms of physics on a loaded machine). Each card's maxRank is also stated per trait in src/data/attackTraits.js (Twin Mount, Incendiary Payload at 3) and per card in src/data/pilotTree.js (rankedExtra). SWARM_RANK_STEPS holds only three lines per card today. Tests pin the old numbers (test/swarm-ranked-cards.test.mjs, test/ovh-01a-pilot-tree.test.mjs).
- **Design call (kept):** SWARM_RANK_MAX becomes 5 once the pooled projectile cap (job 13) and the XP ramp (job 19) have landed and the engine hitch work has not regressed. +1 Shot does NOT move here: it stays at SWARM_RANK_SHOT_MAX = 2 until job 26b. Keep the landed per-rank numbers (+14 hull, +12 shield, +0.35 knock) and extend linearly; Strong Mind is clamped by the 5-row telekinesis table (rank 4 reaches level 5, rank 5 adds nothing and the card should stop being dealt at 4: set its own max). Bounce and Pierce at 5 follow the original table (5 bounces, 5 bodies at -10% damage per body).
- **Build:**
1. swarmRanks.js: SWARM_RANK_MAX = 5; add the rank 4 and 5 lines to every SWARM_RANK_STEPS row except +1 Shot; per-card max where a card cannot use all five (Strong Mind).
2. attackTraits.js: raise maxRank to 5 on the traits behind Bounce, Pierce, Flame; pilotTree.js rankedExtra reads the new constant.
3. Update the pinned tests with the new rule in the message; confirm bench-sim-fight at 400 projectiles at rank 5.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 which goldens moved.
- **Files:** src/data/swarmRanks.js, src/data/attackTraits.js, src/data/pilotTree.js, test/swarm-ranked-cards.test.mjs, test/swarm-rank-table.test.mjs. **Lane:** sim
- **Deletes:** The cap-3 constant value.
- **Done means on:** On. No flag.
- **Check:** node --test test/swarm-ranked-cards.test.mjs test/swarm-rank-table.test.mjs test/ovh-01a-pilot-tree.test.mjs; node scripts/bench-sim-fight.mjs --profile; npm run -s check:sim through own-tree
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-13, fh2-feel-swarm-curve-19, fh2-feel-swarm-curve-05
- **Wave:** 3
