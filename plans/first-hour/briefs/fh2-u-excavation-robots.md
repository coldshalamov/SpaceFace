# fh2-u-excavation-robots: Manufacture excavation robots for your own asteroid works, then set them mining

- **Player gets:** Build a robot factory on your works, make excavation robots, and set them on the rock: labour becomes capital in one visible step.
- **Design call:** Stock drones exist, but nothing lets the player make the workers. One factory machine, one robot type with a build time and cost, assigned to a rock like an existing mining drone group. Robots are bodies that fly and dig where you can see them (R9).
- **Build:**
  1. Add the factory machine row and robot type in src/data/automation.js and the build palette.
  2. In src/systems/automation.js let a finished robot join a mining group.
  3. Add test/u-excavation-robots.test.mjs: a factory makes a robot; the robot mines.
- **Files:** src/systems/automation.js, src/data/automation.js, src/ui/asteroid/buildPalette.js, test/u-excavation-robots.test.mjs. **Lane:** sim.
- **Done means on:** A factory makes robots that mine in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-excavation-robots.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
