# fh2-u-pit-nights: Pit nights: enter a lent-gear Swarm run from the Reach with your Adventure hull

- **Player gets:** A door at the Pit: take your Adventure hull into a Swarm run on lent gear and carry a capped payout home in credits.
- **Design call:** Swarm lends, Adventure owns. Gear stays lent: no Adventure gear into the run, no Swarm points into the Adventure tree. Only the hull carries in, and credits carry out, capped per night. The reverse seam (yard raids as named rounds) already exists and is not touched.
- **Build:**
  1. Add a Pit entry in the Adventure door that starts a Swarm run with the Adventure hull and lent loadout.
  2. In src/systems/swarmHangar.js convert the scrap earned into capped credits on return.
  3. Add test/u-pit-nights.test.mjs: gear stays lent; credits are capped; no points cross.
- **Files:** src/data/swarmMode.js, src/systems/swarmHangar.js, src/systems/missions.js, test/u-pit-nights.test.mjs. **Lane:** sim.
- **Done means on:** The Pit door can be entered from a normal Adventure save and returns capped credits. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-pit-nights.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
