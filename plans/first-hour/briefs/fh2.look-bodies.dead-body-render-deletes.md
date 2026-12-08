# fh2-look-bodies-dead-body-render-deletes: Delete the never-on authored-plate opaque batch

- **Player gets:** Nothing visible changes; the renderer carries one body-batching path and loads less code.
- **Feel / skill / environment:** Feel: unchanged. Skill: unchanged. Environment: unchanged; less code to hitch.
- **Design call:**
  - Built-but-off row 11 (plans/first-hour/catalog/built-but-off.md): `_opaqueBatchEnabled` in renderer.js is never set true, so `opaqueMaterialBatch.js` and its arms never run. The rigid Kestrel/Ashline cohort in `rigidOpaqueBatch.js` is the live path and stays. The Ashline palette is the next job (fh2-look-bodies-ashline-palette-delete); the uncalled retro wrapper is a third (fh2-look-bodies-retro-wrapper-delete).
  - `opaqueMaterialBatch.js`, `supportsOpaqueMaterialBatch` and its import at renderer.js ~562, the arms at renderer.js ~9586 and ~32010, and the partsLibrary.js ~18842-18858 block go. `asteroidRenderer2d/3d` are NOT in src/render (the live asteroid renderers are under src/ui/asteroid/ and are not touched here).
  - Before cutting, `git grep -n "opaqueMaterialBatch\|supportsOpaqueMaterialBatch\|_opaqueBatchEnabled"` over src, scripts and test and handle every hit named below. Any live caller found outside this list stops the cut for that symbol only; report it.
- **Build:**
1. Check `git diff -- src/render/renderer.js src/render/partsLibrary.js` first; remove only your own hunks and leave other agents' edits alone.
2. Delete src/render/opaqueMaterialBatch.js; remove its import and every `_opaqueBatchEnabled` arm from renderer.js; remove the partsLibrary.js block that builds the plate batch.
3. Remove its rows from src/ui/gameGraphModules.js and scripts/engine/inventory.mjs (and any other hit in scripts/ from the grep).
4. Delete test/opaque-material-batch.test.mjs and test/material-batch-key.test.mjs; rewrite any other test the grep names (for example test/rigid-opaque-*.test.mjs, test/foundry-bank-surface.test.mjs) so it no longer imports the module, keeping its still-valid rigid-batch assertions.
5. Run the renderer boot-import test (the node --test file that imports renderer.js; find it with git grep -l "render/renderer.js" test) and check:sim.
- **Files:** src/render/opaqueMaterialBatch.js, src/render/renderer.js, src/render/partsLibrary.js, src/ui/gameGraphModules.js, scripts/engine/inventory.mjs, test/opaque-material-batch.test.mjs, test/material-batch-key.test.mjs, plus any test the grep names. **Lane:** render
- **Deletes:** opaqueMaterialBatch.js and every arm that points at it.
- **Done means on:** Always; there is no switch. A player sees the same bodies drawn by the one live batch path.
- **Check:** node scripts/test-kit/own-tree.mjs --own=<the files above> -- node --test <the named tests and the renderer boot-import test>; npm run -s check:sim; node --check on each edited file.
- **Budget:** 75 minutes. **Seat:** lane (renderer.js is a 30k-line shared file and the edit needs judgement)
- **Depends on:** nothing
- **Wave:** 1
