# fh2-feel-swarm-curve-06: Wide Mind, Long Reel and Rapid Fire as ranks; the old passives leave (DELTA on the landed ranked draft)

- **Player gets:** Not every power is a gun: more hull, a bigger shield, a stronger telekinesis, a longer rope, a faster trigger.
- **Feel / skill / environment:** Feel: you get tougher as you get wilder. Skill: a thrower build stacks Mind and Reel. Environment: Wide Mind boxes a whole pack; Strong Mind throws them harder.
- **Already landed (b5d7be239e3):** Plating (+14 hull per rank through swarmPassiveHullBonus in src/data/swarmDraft.js, welded by swarmElites), Shield (+12 max shield per rank, _maintainShieldRanks in src/systems/swarmElites.js) and Strong Mind (telekinesisLevelFor in src/data/telekinesis.js: one table row per rank, clamped to the table; the Gravity Storm reference is deleted) are ranked cards at rank 3. Each reads the one pilot node count.
- **Design call (kept):** every rank wires to its one existing reader. Corrected numbers: use the landed +14 hull and +12 shield (not percentages). Wide Mind = +1 telekinesis box per rank (base up to the existing maximum, via telekinesisMaxBoxes); Long Reel = +25% Line reach per rank; Rapid Fire = +12% rate per rank. Cards follow the SWARM_RANK_STEPS and pilotTree rankedExtra pattern; Wide Mind and Long Reel replace the single-use nodes in Swarm (mark conjurer_wide_mind and rigger_long_reel adventureOnly like the job 01b duplicates).
- **Still missing (this job builds only this):**
  1. Wide Mind, Long Reel, Rapid Fire as ranked cards: rows in swarmRanks.js (steps and meta), pilotTree.js rankedExtra entries, and the one reader each (telekinesisMaxBoxes; Line reach in the tether system, find with git grep rigger_long_reel; weapon cooldown in weapons.js).
  2. Delete the plated_hull and gun_cycler passives from swarmDraft.js and their readers (plated_hull in swarmElites _maintainPassiveStack; keep swarmPassiveHullBonus for the rank).
  3. Tests per row: test/swarm-nongun-ranks.test.mjs.
  4. Golden: moves Swarm replays; record only into a private folder through own-tree; job 38 copies them.
- **Files:** src/data/swarmRanks.js, src/data/pilotTree.js, src/data/telekinesis.js, src/data/swarmDraft.js, src/systems/swarmElites.js, src/systems/weapons.js, test/swarm-nongun-ranks.test.mjs. **Lane:** sim
- **Deletes:** plated_hull and gun_cycler passives and readers.
- **Done means on:** The three new cards appear in the hand and change boxes, rope reach and rate. No flag.
- **Check:** node --test test/swarm-nongun-ranks.test.mjs test/swarm-ranked-cards.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01
- **Wave:** 1
