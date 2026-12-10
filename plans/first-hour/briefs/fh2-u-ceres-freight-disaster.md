# fh2-u-ceres-freight-disaster: Ceres Freight Disaster: a freight scene where workers, a captain and raiders each want a different outcome

- **Player gets:** A freight accident at Ceres with three parties who each want something else. You can defend, steal, sabotage or simply leave, and leaving is valid.
- **Design call:** Calm until you touch it. Three honest choices in one place, each with a physical consequence on the same bodies; no dialogue tree. Competing goals in one place are where rope, guns and powers combine into stories players retell.
- **Build:**
  1. Author one encounter with three party actors and their goals following existing data encounters.
  2. Add test/u-ceres-freight-disaster.test.mjs: each choice (defend, steal, leave) resolves and no choice is forced.
- **Files:** src/data/encounters/8304-ceres-freight-disaster.js, test/u-ceres-freight-disaster.test.mjs. **Lane:** sim.
- **Done means on:** The scene resolves three ways in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-ceres-freight-disaster.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
