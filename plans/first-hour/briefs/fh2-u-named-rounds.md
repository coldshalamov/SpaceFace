# fh2-u-named-rounds: Rounds have names (Dart Rush, Spitter Rain) and the lane read is shown

- **Player gets:** Each round opens with its name and one line reading where the threat comes from, so the fight is readable at fifty bodies.
- **Design call:** The recipe catalog already composes the waves but no recipe has a name or a presented identity. Add a name and a lane-read line to each recipe and show them on the round banner for two seconds, then the banner leaves the fight clear (no chip over the fight).
- **Build:**
  1. Add name and laneRead to every recipe in src/data/survivalWaves.js.
  2. Show them on the existing round banner in src/ui/survivalHud.js.
  3. Add test/u-named-rounds.test.mjs: every recipe has both fields in plain words.
- **Files:** src/data/survivalWaves.js, src/ui/survivalHud.js, test/u-named-rounds.test.mjs. **Lane:** screens.
- **Done means on:** A normal Swarm run shows each round's name on its banner. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-named-rounds.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 50 minutes.
- **Depends on:** none
