# fh2-look-bodies-dying-hull-ramp-read: A dying hull ramps smoke, sparks and fire, then one hot rupture

- **Player gets:** You watch a big enemy come apart over its throwable window: smoke, venting sparks, fire, then a single bright rupture.
- **Feel / skill / environment:** Feel: a kill is an event. Skill: time your grab inside the window. Environment: the fire lights the deck.
- **Design call:**
  - Medium and up only (those now get the long window from dying-hull-medium-window). The kill beat is already ON; this replaces the flat single-state dying smoke with a staged recipe.
  - It reads the single stage driver from fh2-look-bodies-damage-stages-on-hull (stage 4 = dying) and never recomputes the 60/30/10 thresholds. Within stage 4 the window fraction drives the ramp: smoke from t0, sparks from 35 percent of the window, fire from 65 percent, hull glow rising to the rupture.
  - Particle budget: the existing pooled effect pool; at most 3 emitters per dying hull and at most 6 dying hulls staged at once (others keep smoke only); no new pool, no per-frame emitter creation. The fire shares the damage-stages light request.
- **Build:**
1. Staged recipe in the dyingHull:begin handler (vfx.js), keyed off the stage driver and the window fraction.
2. Extend test/dying-hull-presentation.test.mjs: the three thresholds of the window, the 6-hull cap, small hulls untouched.
- **Files:** src/render/vfx.js, test/dying-hull-presentation.test.mjs. **Lane:** render
- **Deletes:** The flat single-state dying smoke.
- **Done means on:** Always on.
- **Check:** node --test test/dying-hull-presentation.test.mjs through own-tree.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-dying-hull-medium-window, fh2-look-bodies-damage-stages-on-hull
- **Wave:** 3
