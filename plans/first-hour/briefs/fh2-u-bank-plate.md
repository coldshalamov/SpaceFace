# fh2-u-bank-plate: Build your own reflective bank plate on your site and bank shots off it

- **Player gets:** A plate you place and aim on your own works. Your shots, and the enemy's, bounce off it, so the base layout is a weapon you can line up.
- **Design call:** Cannons already cue shots off surfaces and the Foundry has authored bank plates; the player can build none. One placeable, orientable machine row that registers the same reflective surface the authored plates use. No new bounce rule.
- **Build:**
  1. Add a bank_plate row to src/data/sites.js with an orientation field.
  2. Make buildPalette.js place and rotate it; register the plate as a reflective surface through the existing bank-plate path.
  3. Add test/u-bank-plate.test.mjs: a shot aimed at a placed plate leaves along the reflected angle.
- **Files:** src/data/sites.js, src/ui/asteroid/buildPalette.js, test/u-bank-plate.test.mjs. **Lane:** sim.
- **Done means on:** A placed plate in a normal save reflects a player shot. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-bank-plate.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
