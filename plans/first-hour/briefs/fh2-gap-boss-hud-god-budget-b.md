# fh2-gap-boss-hud-god-budget-b: Boss fights keep their beauty at god-mode volume (rest of god-budget)

- **Follow-up to `fh2-gap-boss-hud-god-budget` (9ba3d96019e, PARTIAL).** Landed there: boss-bar phase marks from authored thresholds, a 2.5 s ranked-build plate on a boss kill, a 400-hostile-projectile cap that protects friendly shots.
- **Build (the rest of the brief):**
  1. Hostile shots over the cap fade out over ~150 ms instead of vanishing (untargeted first), and an incoming telegraph dims to 40% while the cap is above 80%.
  2. Particle and decal pools drop oldest non-hero first when full; hero effects (kill burst, boss kill, ranked-throw trail) are never evicted by ambient ones.
  3. The kill plate names the top two individual perks by rank, not families.
  4. Boss marks for bosses without authored scores come from their phase table.
- **Files:** src/combat/projectileFlight.js, src/core/poolCaps.js, src/ui/swarmHudLayer.js, src/ui/survivalHud.js, test/gap-boss-hud-god-budget.test.mjs. Tier 3 (sim). Budget 70 minutes.
