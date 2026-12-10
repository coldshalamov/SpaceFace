# fh2-u-endless-twists: Past round 30, endless rounds stack named twists and Run Over reads the ledger back

- **Player gets:** Round 30 is winnable. Beyond it the run keeps going with a new named twist each round (a boss every fifth) and Run Over lists the twists you beat.
- **Design call:** Endless scaling is by composition and twist count, never by HP or damage. Twists are rows (fast fodder, double champions, dark arena, and so on); incompatible pairs are skipped by a table. The generated round name shows in the round banner.
- **Build:**
  1. In src/data/swarmMode.js extend the endless ladder to pick twists from a table in src/data/survivalWaves.js with a compatibility list.
  2. Show the twist name in src/ui/survivalHud.js and list them at Run Over.
  3. Add test/u-endless-twists.test.mjs: round 31+ carries twists, every fifth is a boss, no incompatible pair.
- **Files:** src/data/swarmMode.js, src/data/survivalWaves.js, src/ui/survivalHud.js, test/u-endless-twists.test.mjs. **Lane:** sim.
- **Done means on:** A run past round 30 in a normal save shows stacked named twists. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-endless-twists.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
