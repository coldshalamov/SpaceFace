# fh2-u-mining-noise-meter: A mining noise meter in flight so you can choose loud rich seams or quiet work

- **Player gets:** While beaming, a small gauge shows how loud you are getting, so you know when it will draw attention.
- **Design call:** Sustained beaming already raises a noise value and a danger cue, but the player cannot see the value. Show it on the mining HUD as a thin bar that only exists while beaming, drawn as a bar not a ring.
- **Build:**
  1. Expose the noise value from src/systems/mining.js in the mining read model.
  2. Draw it in src/ui/miningHud.js while beaming.
  3. Add test/u-mining-noise-meter.test.mjs: the bar rises with beam time and hides when idle.
- **Files:** src/ui/miningHud.js, src/systems/mining.js, test/u-mining-noise-meter.test.mjs. **Lane:** screens.
- **Done means on:** The bar appears while mining in a normal save, checked by one still. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-mining-noise-meter.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 45 minutes.
- **Depends on:** none

2026-12-11: CX-codex-manager-render reverted the noise-event approach: adv-econ-mining diverged at tick 40; HEAD passes. Use a presentation transport that preserves replay events.
