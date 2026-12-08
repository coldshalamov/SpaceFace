# fh2-look-bodies-ashline-palette-delete: Delete the bench-only Ashline factor palette

- **Player gets:** Nothing visible changes; the Ashline cohort keeps its one live draw path.
- **Feel / skill / environment:** Feel: unchanged. Skill: unchanged. Environment: unchanged; fewer renderer arms to maintain.
- **Design call:**
  - Built-but-off row 11: `_ashlineFactorPaletteEnabled` is false from renderer.js ~9672 and only a bench setter flips it. The palette is dead in play. `ashlineFactorPalette.js` has live importers that this job rewrites: `rigidOpaqueBatch.js` (imports ashlineFactorMaterialKey, makeAshlineFactorGeometry, applyAshlineFactorShader), renderer.js (arms ~9307, ~9672, ~32103-32116), the bench setter `setAshlineFactorPaletteForBench`, src/ui/gameGraphModules.js, scripts/engine/inventory.mjs, and tests (test/ashline-factor-palette.test.mjs, test/ashline-hull-submission.test.mjs, test/rigid-opaque-ashline-retro-cohort.test.mjs, test/hull-stencil-decals.test.mjs, test/foundry-batch-warm-key.test.mjs, test/rigid-opaque-batch.test.mjs).
  - The ordinary Ashline cohort path (default material key, no factor shader) is the one that stays. Anything in rigidOpaqueBatch.js that exists only to feed the factor palette goes with it; the plain cohort code stays byte-for-byte.
- **Build:**
1. `git diff -- src/render/renderer.js src/render/rigidOpaqueBatch.js` first; touch only your own hunks.
2. In rigidOpaqueBatch.js drop the ashlineFactorPalette import and the three call sites; in renderer.js drop the `_ashlineFactorPaletteEnabled` field, the guard at ~9307, the bench getter and setter at ~32103-32116.
3. Delete src/render/ashlineFactorPalette.js and test/ashline-factor-palette.test.mjs; remove its rows from gameGraphModules.js and inventory.mjs.
4. Rewrite the other named tests so they assert the plain cohort path only; keep every still-valid assertion.
5. Run the renderer boot-import test and check:sim.
- **Files:** src/render/ashlineFactorPalette.js, src/render/rigidOpaqueBatch.js, src/render/renderer.js, src/ui/gameGraphModules.js, scripts/engine/inventory.mjs, test/ashline-factor-palette.test.mjs, test/ashline-hull-submission.test.mjs, test/rigid-opaque-ashline-retro-cohort.test.mjs, test/hull-stencil-decals.test.mjs, test/foundry-batch-warm-key.test.mjs, test/rigid-opaque-batch.test.mjs. **Lane:** render
- **Deletes:** ashlineFactorPalette.js, the bench setter and every arm that reads the flag.
- **Done means on:** Always; no switch. Ashline hulls draw exactly as they do today.
- **Check:** node scripts/test-kit/own-tree.mjs --own=<the files above> -- node --test <the named tests and the renderer boot-import test>; npm run -s check:sim.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-dead-body-render-deletes
- **Wave:** 1
