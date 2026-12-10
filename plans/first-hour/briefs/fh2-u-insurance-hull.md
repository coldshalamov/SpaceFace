# fh2-u-insurance-hull: The Insurance Hull: catch a hauler arranging its own scuttle for the payout

- **Player gets:** A hauler drifts to a quiet spot and starts to scuttle itself. You can let it go, report it, or tow it in mid-act; each earns a different favour or reputation.
- **Design call:** A crime you can witness, join or stop, answered by the world, with no new combat system. Evidence is physical (the hull, the cargo, the quiet place); a staged-collision variant is the same scene with a second ship. Three outcomes, each one line of consequence.
- **Build:**
  1. Author the encounter following existing data encounters with three exits.
  2. Add test/u-insurance-hull.test.mjs: each exit resolves once and writes its consequence.
- **Files:** src/data/encounters/8302-the-insurance-hull.js, test/u-insurance-hull.test.mjs. **Lane:** sim.
- **Done means on:** The scene can be met and resolved three ways in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-insurance-hull.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
