# fh2-d-practice-yard-retire-dione: The Dione target-practice offer is retired and points to the yard beside Helios

- **Player gets:** Dione no longer offers a practice range; the Helios board and hail point to the yard instead.
- **Design call:** Delete the mission, its board offer and its flag. A save that already carries the Dione flag loads and the flag is ignored. Callers in missions.js and missionBoardOps.js are removed.
- **Build:**
  1. Remove the offer and its callers.
  2. Test: an old save with the flag loads; no Dione offer appears.
- **Files:** src/missions/dioneTargetPractice.js, src/systems/missions.js, src/systems/missionBoardOps.js, test/practice-yard-no-dione.test.mjs. **Lane:** sim.
- **Deletes:** src/missions/dioneTargetPractice.js and its callers.
- **Done-when:** No Dione practice offer exists on the default launch. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/practice-yard-no-dione.test.mjs; npm run -s check:sim.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** fh2-d-practice-yard-place
