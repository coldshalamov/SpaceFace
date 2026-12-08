# fh2-feel-swarm-curve-09b: The 15 shelf recipes and the trait rows leave the Bench

- **Player gets:** The Bench shows guns, hulls, heals and call-ins only; traits are cards.
- **Feel / skill / environment:** Feel: a shop you can read. Skill: spend on what the hand will not give. Environment: n/a.
- **Design call:**
  - Rows that STAY on the shelf: guns, hulls, heals, call-ins. Rows that GO: every trait module and passive (all are primitives now or replaced by job 06).
  - Delete the survivalEvolutions.js shelf recipes (15, two are orphans). The 5 pilot evolutions in pilotTree.js are the kept capstones and are a different data set: a test asserts no pilotTree evolution id is touched and no recipe id collides.
- **Build:**
1. Strip trait rows in swarmDraft.js, data/survivalDraft.js and systems/survivalDraft.js (the 2,590-line system keeps the gear path only).
2. Delete the recipes and the two orphans; fix the tests that pin them.
3. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmDraft.js, src/data/survivalDraft.js, src/systems/survivalDraft.js, src/data/survivalEvolutions.js, test/swarm-depth.test.mjs. **Lane:** sim
- **Deletes:** The 15 recipes and the trait rows.
- **Done means on:** The Bench shows gear only. No flag.
- **Check:** node --test test/swarm-depth.test.mjs test/pilot-tree-no-dead-cards.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 75 minutes. **Seat:** zcode
- **Depends on:** fh2-feel-swarm-curve-09
- **Wave:** 2
