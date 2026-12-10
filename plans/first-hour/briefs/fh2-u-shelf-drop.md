# fh2-u-shelf-drop: The Shelf Drop: the face you are cutting lets go; latch the payable boulder or dive clear

- **Player gets:** Mining a rich face, the rock lets go: one payable boulder tumbles out among rubble. Latch it for the pay or dive clear.
- **Design call:** Mining as a physics event: the rock you broke becomes the hazard and the prize in the same second. One encounter, one payable boulder, rubble that hurts only through ordinary collision. Telegraphed by a visible crack and a sound a second before.
- **Build:**
  1. Author the encounter following existing data encounters; trigger from sustained beaming on a marked face.
  2. Add test/u-shelf-drop.test.mjs: the crack telegraph precedes the drop; the boulder is ropeable.
- **Files:** src/data/encounters/8301-the-shelf-drop.js, test/u-shelf-drop.test.mjs. **Lane:** sim.
- **Done means on:** A marked face in a normal save can drop its boulder. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-shelf-drop.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 70 minutes.
- **Depends on:** none
