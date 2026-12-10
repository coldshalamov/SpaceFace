# fh2-u-radiation-totem: Tow a Radiation Source that doses friend and foe alike

- **Player gets:** A towable radiation source: drag it into a crowd and everything near it takes slow damage, including you, so you tow it, drop it and leave.
- **Design call:** The totem table (arc, fire, and the Gravity Core job) gains a radiation kind. The carrier takes the same ticks as everyone else: that honest price keeps it readable. Damage is a plain ordinary damage tick with the carrier credited as the source. It builds on the table the Gravity Core job reworks, so it waits for that job.
- **Build:**
  1. Add a radiation kind to the totem table in src/data/hazardTotems.js (radius, tick, falloff).
  2. Apply the dose in src/systems/hazardTotems.js to every body in radius including the carrier.
  3. Add test/u-radiation-totem.test.mjs: the carrier and a nearby enemy both take ticks; a far body takes none.
- **Files:** src/data/hazardTotems.js, src/systems/hazardTotems.js, test/u-radiation-totem.test.mjs. **Lane:** sim.
- **Done means on:** A radiation source can be latched and towed in a normal save and doses everything near it. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-radiation-totem.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 70 minutes.
- **Depends on:** fh2-feel-environment-space-totem-director
