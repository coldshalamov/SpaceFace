# fh2-converge-old-drill-screen-delete: The old 2D drill screen object is deleted; the 3D dig stays

- **Player gets:** No visible change: mining uses the 3D asteroid screen. A 3,300-line file shrinks to the few helpers still used.
- **Feel / skill / environment:** n/a (backend). Keep list: the asteroid works view.
- **Design call:** Converge packet D-U7. In `src/ui/screens/drill.js` delete `:1299-3088` (the old screen object). KEEP `createDrillInputController`, `spawnParticleBurst`, `stepParticles`, `resolveDrillControlMap`. Move the kept helpers into the module that imports them if the file would be under ~300 lines, and delete `drill.js`.
- **Build:** 1. Grep importers of every export of `drill.js`. 2. Delete the dead range and its motion reads. 3. Rewrite `check-ui-screen-imports.mjs:13` and the drill checks above that reads the file's source.
- **Files:** `src/ui/screens/drill.js`, `scripts/check-ui-screen-imports.mjs`, `scripts/check-drill-smooth.mjs`, `test/drill-struct-check.test.mjs`, `test/drill-palette.test.mjs`, `test/drill-polish.test.mjs`. **Lane:** screens
- **Deletes:** ~1,790 lines.
- **Done means on:** Mining an asteroid opens the 3D dig exactly as before.
- **Check:** `node scripts/ui-bench.mjs --shot=<asteroid works id>` (open the PNG); node --check; the rewritten check scripts.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 3
