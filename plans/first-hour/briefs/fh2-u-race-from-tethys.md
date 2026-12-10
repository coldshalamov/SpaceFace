# fh2-u-race-from-tethys: Racing starts from the Tethys bypass: fly there to enter

- **Player gets:** The race board is not only a menu entry: fly to the Tethys bypass and the start gate is there; the race is a place in the world.
- **Design call:** Racing exists only as a menu screen today. Put the start gate at the Tethys bypass as a place object that opens the existing race board when you fly into it; the menu entry stays as a second door. The practice range stays as it is.
- **Build:**
  1. Add a race start place to the Tethys entry in src/data/sectors.js.
  2. In src/ui/screens/raceBoard.js accept being opened from the place, passing the gate position.
  3. Add test/u-race-from-tethys.test.mjs: flying into the gate opens the board.
- **Files:** src/ui/screens/raceBoard.js, src/data/sectors.js, test/u-race-from-tethys.test.mjs. **Lane:** screens.
- **Done means on:** Flying into the Tethys gate opens the race board in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-race-from-tethys.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
