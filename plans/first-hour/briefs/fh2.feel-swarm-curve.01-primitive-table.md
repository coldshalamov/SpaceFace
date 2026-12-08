# fh2-feel-swarm-curve-01: One rank record for every Swarm power (DELTA on the landed ranked draft)

- **Player gets:** Every gun and non-gun power in a Swarm run is one ranked entry on one record, so combinations come from the table and never from one-off code.
- **Feel / skill / environment:** Feel: a rank-up is a visible, audible change to your very next shot. Skill: the build you hold is a sentence you can say ("two bounces, pierce, three bolts"). Environment: the same ranks ride on rope-thrown and telekinesis-thrown bodies (jobs 14 and 15).
- **Already landed (b5d7be239e3, "Swarm ranked draft"):** Ranks live in src/data/swarmRanks.js: a card's rank is the count of its id in run.pilot.nodes (swarmRunRank / pilotRankIn), SWARM_RANK_MAX = 3, SWARM_RANK_SHOT_MAX = 2, SWARM_RANK_STEPS holds the next-rank line, SWARM_RANK_TRAITS maps a card to its attack trait, swarmRankAttackStacks feeds the shared attack compiler. There is no swarmPrimitives.js and no run.primitives; do not build a second ledger. Cards: +1 Shot (gunner_plus_shot, cap 2 on cost grounds), Bounce, Pierce, Flame, Knockback, Plating (+14 hull), Shield (+12 shield), Strong Mind (one telekinesis table row per rank). The original plan's separate table file, the run.primitives record and a saved-run migration are NOT needed: the pilot node count is the one record and it already saves.
- **Design call (kept from the original):** one place holds every per-rank fact; partners and "composes" lines are data, not code. The home is src/data/swarmRanks.js (extend it; do not create swarmPrimitives.js, and every later brief that says swarmPrimitives.js means swarmRanks.js).
- **Still missing (this job builds only this):**
  - GOD_RANK_TOTAL = 12 exported once (the sum of held ranks that counts as god mode); nobody hard-codes 12. SWARM_RANK_MAX stays the one cap constant (job 26 raises it).
  - A per-card meta row beside SWARM_RANK_STEPS: family (gun|body|mind|line), branch it scores for, partners (ids), one plain "composes" line per partner. Pairs (both ways): shot-bounce, shot-pierce, flame-knockback, flame-pierce, knockback-strong_mind, strong_mind-wide_mind, strong_mind-long_reel, plating-shield, rapid-shot. Helpers: partnersOf(id), swarmRankTotal(run), canRank(run, id).
  - The event run:primitiveRanked {id, rank, total} from runSession on every ranked pick (audio job 07, strip job 31 and combos job 32 listen).
- **Build:**
1. swarmRanks.js: GOD_RANK_TOTAL, the meta rows, partnersOf, swarmRankTotal, canRank.
2. runSession.js: emit run:primitiveRanked where a ranked pick commits (find the commit with git grep run:pilotChosen).
3. Test: test/swarm-rank-table.test.mjs (every partner exists, every ranked id has a step line and a meta row, total counts ranks, event fires once per pick). Keep test/swarm-ranked-cards.test.mjs green.
- **Files:** src/data/swarmRanks.js, src/systems/runSession.js, test/swarm-rank-table.test.mjs. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Every Swarm pick fires the event; the meta rows exist. No flag; wired into the ordinary route.
- **Check:** node --test test/swarm-rank-table.test.mjs test/swarm-ranked-cards.test.mjs; node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim (the hash must NOT move: data and an event only)
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
