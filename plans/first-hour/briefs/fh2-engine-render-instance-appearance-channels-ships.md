# fh2-engine-render-instance-appearance-channels-ships: Ship hit flash, tint, dissolve and status effects through the one per-entity ship path

- **Player gets:** A struck ship flashes, a dying one dissolves, status matter (freeze, fire) sits on the hull, on every ship.
- **Design call:** Ships draw per entity (`renderer.js`, `hullHitFlash.js`). Keep that one path; give it the same per-body appearance record the instance layer uses for rocks (flash level, tint, dissolve, glow), so `hullHitFlash` has a single decay book and the vfx readers (`cameraWitness.js`, status vfx) read ship geometry the same way as rock geometry. No ship instance feed. Do not flatten authored tints or lit identity trims.
- **Depends on:** fh2-engine-render-instance-appearance-channels (rocks half).
- **Check:** `node --test test/instance-appearance-ships.test.mjs`; one hero-ship still before and after, opened: silhouette and trim colour unchanged.
- **Budget:** 80 minutes. Tier 3.

**Files:** `src/render/hullHitFlash.js`, `src/render/renderer.js`, `src/render/cameraWitness.js`, `test/instance-appearance-ships.test.mjs` **Lane:** render
