# fh2-u-faction-strike-chains: Push a faction war with strike chains at tense moments

- **Player gets:** When a war is tense, you can run a short chain of strikes for one side, and the chart shows the front moved a little.
- **Design call:** The war sim runs daily with tension and momentum the player cannot see or steer. A chain nudges momentum only: bounded, one nudge per faction pair per day, and it never flips a sector alone. It is played combat, not a menu.
- **Build:**
  1. Add a read of war state and a strike chain event in src/systems/factions.js.
  2. Show the nudge on the chart in src/ui/galaxyMap.js.
  3. Add test/u-faction-strike-chains.test.mjs: one nudge per pair per day; no flip by chain alone.
- **Files:** src/systems/factions.js, src/ui/galaxyMap.js, test/u-faction-strike-chains.test.mjs. **Lane:** sim.
- **Done means on:** A tense war offers a strike chain in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-faction-strike-chains.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
