# fh2-look-world-particle-pool-callers-move: Sparks and embers come from the pool on every impact and kill

- **Player gets:** Impacts throw bright streaks that bounce off the Foundry plate and fall; kills and fires shed embers that cool white to orange to dark; big fights stay smooth because none of it costs the main thread per particle.
- **Feel / skill / environment:** Feel: hits have heat. Skill: a bigger throw throws more and hotter sparks, so power reads at a glance. Environment: in the hall sparks obey the floor; in space they do not.
- **Design call:**
  - Moves the three CPU spark and ember callers onto `pool.spawnSpark` and `pool.spawnEmber` from `fh2-look-world-particle-pool-spark-ember-families`, and deletes their CPU loops in the same change. Spark counts scale with impact energy (a 1.5 times heavier throw spawns about 1.5 times the sparks, capped per event at 24); kill embers 10 to 18 by hull mass.
  - Runs after `fh2-feel-verbs-tk-shatter-shards` (same files `fragmentFamilies.js`, `combatContactVfx.js`) and after `fh2-look-world-foundry-light-splat-sources` (same explosion VFX files).
- **Build:**
  1. Switch `weaponImpactVfx.js`, `combatContactVfx.js` and `explosionPresentationVfx.js` to the pool; delete the CPU spark and ember loops.
  2. Update the existing tests that pinned the CPU path (`test/vfx-particle-transport.test.mjs`, `test/vfx-material-aftermath.test.mjs` if they import the loops) with the new rule in the message.
  3. The Foundry set hands its deck to the pool: `setFloorPlane(deckY)` at mount, cleared at unmount. Nothing calls it at HEAD, so the bounce the families job built cannot happen in game until this does.
  4. Shoot `foundry-r12-t300`; open it; sparks and embers visible, bounded.
- **Files:** `src/render/vfx/weaponImpactVfx.js`, `src/render/vfx/combatContactVfx.js`, `src/render/vfx/explosionPresentationVfx.js`, `src/render/arenaSets/foundrySet.js`, `test/vfx-particle-transport.test.mjs`, `test/vfx-material-aftermath.test.mjs`. **Lane:** render
- **Deletes:** The CPU spark and ember loops in the three caller files.
- **Done means on:** Every impact and kill in every mode.
- **Check:** Own-tree `node --test` on the edited tests; one still opened by eye; `npm run -s check:sim` must not move (presentation only).
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-particle-pool-spark-ember-families, fh2-feel-verbs-tk-shatter-shards, fh2-look-world-foundry-light-splat-sources
- **Wave:** 3
