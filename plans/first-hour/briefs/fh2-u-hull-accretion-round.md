# fh2-u-hull-accretion-round: A Swarm round where latched bodies stick to your hull and grow your mass until you can ram the boss

- **Player gets:** A round where whatever you latch sticks to you. You start a hummingbird and finish a wrecking ball with a hull of rubble that can ram the boss.
- **Design call:** Mass decides who moves, so growing mass flips the player from hummingbird to wrecking ball in one round. Build it on the existing Gyre Snare accretion (no second accretion system): a mutator that turns latch into stick, capped by total attached mass.
- **Build:**
  1. Add an accretion mutator row in src/data/survivalMutators.js with a mass cap.
  2. In src/systems/survivalMutators.js switch latch behaviour to stick using the Gyre Snare attach path.
  3. Add test/u-hull-accretion-round.test.mjs: a latched body sticks; the cap holds.
- **Files:** src/data/survivalMutators.js, src/systems/survivalMutators.js, src/systems/gyreSnare.js, test/u-hull-accretion-round.test.mjs. **Lane:** sim.
- **Done means on:** The mutator can be drawn in a normal Swarm run and the stuck mass changes how the ship flies. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-hull-accretion-round.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
