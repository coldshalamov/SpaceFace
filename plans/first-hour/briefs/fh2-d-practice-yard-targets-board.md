# fh2-d-practice-yard-targets-board: The practice yard has drone targets and a records board that remembers your best

- **Player gets:** Shoot or throw things at drone targets that fly set courses, and read your best times and counts on a board in the yard.
- **Design call:** Drone targets are harmless bodies on set courses at three speeds. The board records the best score per drill, kept in one small saved record with a migration that defaults an old save to empty. No rewards; pride only.
- **Build:**
  1. Targets and drills in practiceYard.js.
  2. Records board data and save record with migration and an old-save fixture.
  3. Test: a drill finishes, the best record updates and survives save and load.
- **Files:** src/systems/practiceYard.js, src/data/heliosPracticeYard.js, src/save/migrations.js, test/practice-yard-board.test.mjs. **Lane:** sim.
- **Deletes:** Nothing.
- **Done-when:** Records persist across save and load in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/practice-yard-board.test.mjs; npm run -s check:sim.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** fh2-d-practice-yard-place
