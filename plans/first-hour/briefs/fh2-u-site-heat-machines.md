# fh2-u-site-heat-machines: Heat you can duct into the rock: radiator, coolant and battery machines

- **Player gets:** On your own asteroid works, machines run hot and the rock is the heatsink. Three new machines (Radiator Mast, Coolant Loop, Battery Bank) let you place cooling and storage where the geology allows, and an overheated machine throttles and faults visibly.
- **Design call:** The thermal model already prices placement against geology and names these three machines as its unbuilt next roster. Add them as ordinary SITE_MACHINES rows that the build palette already draws; no income-per-minute screen (R9). Throttle and fault show on the machine itself. New machines follow the asteroid works design law, not the voided console shell.
- **Build:**
  1. Add the three rows to src/data/sites.js with power, cost, install time and thermal terms.
  2. Teach src/systems/siteThermalModel.js to count their cooling and storage and to throttle then fault an overheated machine.
  3. The palette in src/ui/asteroid/buildPalette.js reads the rows; confirm they appear.
  4. Add test/u-site-heat-machines.test.mjs: a hot machine throttles; adding a Radiator Mast cools it.
- **Files:** src/systems/siteThermalModel.js, src/data/sites.js, src/ui/asteroid/buildPalette.js, test/u-site-heat-machines.test.mjs. **Lane:** sim.
- **Done means on:** The three machines appear in the build palette of a normal save and change a site's heat. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-site-heat-machines.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 75 minutes.
- **Depends on:** none
