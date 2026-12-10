# fh2-u-plate-orbit: Kill plates orbit your ship as a shield you can throw

- **Player gets:** Plates from what you destroy gather into an orbit that blocks some fire; release and they fly where you aim. Defence is the next attack.
- **Design call:** Mass decides who moves, in one verb. Reuse the telekinesis body-holding verb: it already holds bodies; an orbit is holding up to six plates at fixed radius with a throw on release. No second capture system. Orbiting plates are bodies, not a ring graphic.
- **Build:**
  1. Add an orbit hold mode to src/systems/telekinesis.js with the plate cap and radius from src/data/telekinesis.js.
  2. Orbiting plates intercept shots through ordinary collision; release throws them along the aim.
  3. Add test/u-plate-orbit.test.mjs: plates gather, block a shot, and throw on release.
- **Files:** src/systems/telekinesis.js, src/data/telekinesis.js, test/u-plate-orbit.test.mjs. **Lane:** sim.
- **Done means on:** Plates orbit and throw in a normal Swarm run. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-plate-orbit.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
