# fh2-u-drift-kelp: Drift kelp strands snag your Line and swing you like a heavy anchor

- **Player gets:** A slow drifting strand of living kelp in open space: rope it and it is a heavy anchor you can swing around, or fly through it and it tangles you and drags.
- **Design call:** A living thing the Line can use. Kelp is a chain of light bodies with a heavy root; the rope latches any link, mass decides who moves (rope never refuses). It is passive: calm until touched, never damages. It is one species row plus one body builder in the existing ecology system, not a new system.
- **Build:**
  1. Add a drift_kelp species row (data) and a builder that spawns the strand as linked bodies with one heavy root.
  2. Make it ropeable through the ordinary latch path; tangling uses the existing drag and constraint rules.
  3. Add test/u-drift-kelp.test.mjs: the strand spawns, the rope latches a link, a swing moves the ship about the root.
- **Files:** src/data/alienEcology.js, src/systems/alienEcology.js, test/u-drift-kelp.test.mjs. **Lane:** sim.
- **Done means on:** A strand appears in a living sector of a normal save and can be roped and swung. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-drift-kelp.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
