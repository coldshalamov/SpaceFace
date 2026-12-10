# fh2-u-countersign: COUNTERSIGN: steal a machine's authority and use the same machine against its owners

- **Player gets:** A checkpoint gun answers to a keyed order. Take the key and the same gun fires on its owners.
- **Design call:** Steal-and-use is the environmental kill fantasy: the player's rope and mass turned on the place's own equipment. One machine, one key body you can latch and carry, one window of control that ends when the key is cut.
- **Build:**
  1. Author the encounter with a keyed gun and a carriable key body following existing data encounters.
  2. Add test/u-countersign.test.mjs: carrying the key flips the gun; cutting it flips it back.
- **Files:** src/data/encounters/8305-countersign.js, test/u-countersign.test.mjs. **Lane:** sim.
- **Done means on:** The key flip works in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-countersign.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
