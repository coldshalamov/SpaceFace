# fh2-feel-swarm-curve-26: Rank cap to five

- **Player gets:** Every primitive can reach rank 5, so a long run climbs further toward god.
- **Feel / skill / environment:** Feel: more to chase. Skill: deeper builds. Environment: ranks 4 and 5 are already budgeted in the table.
- **Design call:**
  - SWARM_RANK_CAP = 5 once the pooled projectile cap (job 13) and the XP ramp (job 19) have landed. Ranks 4 and 5 numbers (five and six parallel bolts, flame r4 and r5, and the rest) are already in the table, so this is one constant. Job 05 already tests the pip layout at cap 5.
- **Build:**
1. Flip the constant; rerun table tests; confirm bench-sim-fight at 400 projectiles at rank 5.
2. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmPrimitives.js, test/swarm-primitives.test.mjs. **Lane:** sim
- **Deletes:** The cap-3 constant value.
- **Done means on:** On. No flag.
- **Check:** node --test test/swarm-primitives.test.mjs; node scripts/bench-sim-fight.mjs --profile; npm run -s check:sim through own-tree
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-13, fh2-feel-swarm-curve-19, fh2-feel-swarm-curve-05
- **Wave:** 3
