# fh2-look-bodies-damage-stages-on-hull: Hulls show 60, 30 and 10 percent damage stages you can read

- **Player gets:** A hurt ship scorches, then smokes, then burns; you can tell which enemy is nearly dead from its body alone.
- **Feel / skill / environment:** Feel: attrition. Skill: finish the weak one, spare the ammunition. Environment: burning hulls light the deck around them.
- **Design call:**
  - This job owns the ONE stage driver: `hullDamageStage(fraction)` in a new tiny src/render/hullDamageStage.js returns 0 above 0.60, 1 at 0.60 and below (scorch), 2 at 0.30 and below (smoke), 3 at 0.10 and below (fire), and 4 when the hull is in its dying window. Presented hull fraction is the only input (the presented pose, never sim state). fh2-look-bodies-dying-hull-ramp-read reads this same value for stage 4 and never recomputes thresholds.
  - Stage 1: the directed-wear scorch channel rises to 0.4 and sparks at most one per 1.5 s. Stage 2: a smoke wisp at 4 per second. Stage 3: fire licks at 8 per second plus a 6 Hz engine flicker (steady glow under reducedFlash).
  - Particle budget: all particles come from the existing pooled effect pool in vfx.js, no new pool and no per-frame emitter creation; at most 3 staged emitters per hull and at most 12 hulls emitting at once (nearest to the camera first; further hulls show the stage-1 surface scorch only).
  - Render only; no sim change, no golden moves.
- **Build:**
1. New hullDamageStage.js and a unit test of the thresholds.
2. illustratedSurface.js: a per-hull scorch uniform fed by the stage (the directed-wear sheet's scorch channel).
3. vfx.js: the stage-keyed emitters with the budget above, driven from presented hull fraction.
4. Test (test/damage-stages.test.mjs): thresholds, budget cap of 12 hulls, no emitters at stage 0.
- **Files:** src/render/hullDamageStage.js, src/render/illustratedSurface.js, src/render/vfx.js, test/damage-stages.test.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Always on.
- **Check:** node --test test/damage-stages.test.mjs through own-tree; world-stills foundry-r12-t700 opened.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-directed-wear-sheet
- **Wave:** 3
