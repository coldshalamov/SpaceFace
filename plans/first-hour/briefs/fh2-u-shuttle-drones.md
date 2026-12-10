# fh2-u-shuttle-drones: Reusable shuttle drones fly ore home and bring goods back

- **Player gets:** A Shuttle Dock on your asteroid works launches a drone that carries ore to a station and comes back with goods, flying a real lane you can watch, escort or intercept.
- **Design call:** Today courier pods fly one way and are lost. A shuttle is the reusable tier: it returns, can be shot down (the loss chance is seeded as for pods), and flies a visible lane (R9: work is seen outside the board). One new machine row and a round-trip state in the logistics system.
- **Build:**
  1. Add Shuttle Dock to the SITE_MACHINES rows in src/data/sites.js.
  2. In src/systems/siteLogistics.js add a round-trip shuttle: out with ore, back with the return load, with the existing seeded loss chance.
  3. Add test/u-shuttle-drones.test.mjs: a launched shuttle returns and delivers; a lost one does not.
- **Files:** src/systems/siteLogistics.js, src/data/sites.js, test/u-shuttle-drones.test.mjs. **Lane:** sim.
- **Done means on:** A built Shuttle Dock sends a drone out and back in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-shuttle-drones.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 75 minutes.
- **Depends on:** none
