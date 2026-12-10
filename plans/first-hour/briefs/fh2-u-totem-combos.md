# fh2-u-totem-combos: Overlap two towed hazards and they combine into a named joint effect

- **Player gets:** Drag two hazards together and they make something neither does alone (an arc and a fire become a Lightning Ball; a radiation source and a bell become a sterile burn).
- **Design call:** Two verbs on the same bodies plus one joint payoff, started by the player towing them together. At most two live combos in a room (no pinball: the player starts every chain). The combo is a table row keyed by the pair, with its own short name stencilled on the floor.
- **Build:**
  1. Add a pair table to src/data/hazardTotems.js with two to four rows.
  2. In src/systems/hazardTotems.js detect overlap, spawn the joint effect, and cap two live combos per room.
  3. Add test/u-totem-combos.test.mjs: overlap makes the combo; a third pair in the room does not.
- **Files:** src/data/hazardTotems.js, src/systems/hazardTotems.js, test/u-totem-combos.test.mjs. **Lane:** sim.
- **Done means on:** Two towed hazards pulled together make a named combo in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-totem-combos.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 70 minutes.
- **Depends on:** fh2-u-radiation-totem, fh2-u-shield-bell
