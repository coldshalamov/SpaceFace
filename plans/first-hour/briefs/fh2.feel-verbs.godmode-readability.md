# fh2-feel-verbs-godmode-readability: Fights stay readable when the screen fills with shots

- **Player gets:** At late-run density your bolts are thin and cool, enemy fire warm and thick, sparks merge, and thrown-body impacts always win the draw budget. You can still see what is going to hurt you.
- **Feel / skill / environment:** Feel: a sea of bolts you can still parse; this is the board's headline frame. Skill: threats stay visible when you are strongest. Environment: unchanged.
- **Design call:** Density target (advisor call 1): at most 400 player projectiles, 6,000 GPU particles. Spark priority: hero impacts, then thrown-body impacts, then bolts; low-priority sparks merge per 20 px cell. Player bolts cool additive 1.5 px; enemy bolts warm 2.5 px; one hue rule (cool is the player's, warm is hostile). The budget is applied at the emit sites in `combatContactVfx.js` through `vfxBudget.js`, so it does not depend on which particle pool draws them (the GPU pool of `F4-VFX` can land before or after). The 400-bolt count itself comes from the pooled projectile core (`fh2-feel-swarm-curve-13-projectile-cap-fold`), which this job depends on, and the look is judged at that density.
- **Build:**
  1. Add priority classes in `src/render/vfx/vfxBudget.js` and apply them in `combatContactVfx.js`; merge low-priority sparks per cell.
  2. Bolt width and hue rule in the projectile render path (player cool 1.5 px, enemy warm 2.5 px).
  3. Test `test/vfx-budget-priority.test.mjs`: priority order under a full budget, merge per cell.
  4. Look: the `bolts` stage of `fh2-feel-verbs-verb-stills` at the density target; open the PNG and judge that enemy fire reads.
- **Files:** src/render/vfx/vfxBudget.js, src/render/vfx/combatContactVfx.js, test/vfx-budget-priority.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Late Swarm. Lands switched on, no flag.
- **Check:** node --test test/vfx-budget-priority.test.mjs; world-stills `bolts` still opened and judged
- **Budget:** 60
- **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-13, fh2-feel-swarm-curve-08, fh2-feel-verbs-verb-stills
- **Wave:** 3

Absorbs `fh2-feel-swarm-curve-33-chaos-readability` (same goal: at full density your ship and their fire stay readable). Also in scope: `src/render/weapons/energyBoltPool.js` and `src/render/vfx/hazardFireVfx.js` bolt and fire readability, with stills via `scripts/engine/world-stills.mjs`. Its brief is deleted.
