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
- **Lead amendment (12-09, verified at HEAD — rescopes to genuinely missing work; the 60/30/10 ladder already shipped):**
  1. **No new driver, no duplicate emitters.** `bodyDamageTier` + `BODY_TIER_FRACTIONS=[0.6,0.3,0.1]` already live in `src/render/vfx/bodyHitRead.js:26-42`, wired into vfx.js (_emitDamageSmoke :17221 off wound seats, smoke/sparks/fire rates :218), tested ovh-06b. Stage 4 dying ramp also exists (dyingHull.js + vfx _updateDyingHulls :6164-6230 reusing _emitDamageSmoke). Building the brief's hullDamageStage.js/emitters as written would double-emit. DO NOT create hullDamageStage.js.
  2. **This job's real scope:** (a) ONE driver: fold competing tier tables (`src/render/ships/shipDamage.js:30-38` 75/50/25/5, `kestrelDamage.js:33-38`) onto bodyDamageTier — delete/merge replaced tiers, move their callers, keep each caller's visual rates via tierEmitRates reconciliation (report per-caller mapping); (b) 12-nearest-camera cap on damage emissions in _emitDamageSmoke gating (genuinely unbuilt; existing TRAIL_REDUCED_EMIT_CAP=18 is trail-tier, not this cap) — hulls beyond 12 emit nothing, still read via existing static directed wear; (c) hull-fraction input stays the live code's `e.hull/e.hullMax` presented read (vfx.js:15349,16867) — brief's "presented only, never sim" claim is void, name the real input.
  3. **Stage-1 surface scorch delta DROPPED:** directed-wear scorch is a static texture G-channel on SHARED cached materials (illustratedWear.js:12, partsLibrary installs sfWearStrength per class) — a per-hull dynamic uniform would need clone/instancing surgery in partsLibrary+illustratedWear. Not in this job's value; static wear remains the stage-1 read. If stills show no readable change at ≤60%, report honestly — do not smuggle clone surgery in.
  4. Rates: keep existing tierEmitRates (smoke 9/14/18, sparks 7/9, fire 12) — brief's 4/s and 8/s are superseded. Dying stage-4 seam stays as-is (downstream ramp-read job reads existing behaviour, note in report).
  5. Files: src/render/vfx.js, src/render/vfx/bodyHitRead.js (if cap/driver merge touches it), src/render/ships/shipDamage.js, src/render/ships/kestrelDamage.js (path verify), test/damage-stages.test.mjs (new). illustratedSurface.js drops out unless your grep proves a needed hook (report).
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-directed-wear-sheet
- **Wave:** 3
