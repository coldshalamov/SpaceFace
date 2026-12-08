# fh2-engine-render-readers-camera-vfx-move: Camera, VFX and effects find a ship's drawn position through the one reader

- **Player gets:** Camera follow, thruster plumes, tether cables and power effects stay glued to the hulls they belong to.
- **Feel / skill / environment:** Feel: effects belong to bodies. Skill: none. Environment: none.
- **Design call:**
- Rebuild.E critic 4: `src/render/representativeCombatActors.js` has 13 importers, not the 8 of the runtime file. Each moves to `presented(id, out)` (or keeps `representativeActorForId` as a thin shim over it for the camera).
- This job moves the render-side ones: `camera.js` (lines 389 and 974), `shipPitchPresentation.js`, `vfx.js`, `vfx/doctrineTellVfx.js`, `vfx/kit/powerFx.js`, `vfx/tetherCableEventMethods.js`, `partsLibrary.js`, `presentedAnchor.js`, `renderer.js`. The UI ones are `fh2-engine-render-readers-hud-move`.
- **Build:**
1. For each importer, replace the call with `presented()`; delete the dead import.
2. Test each moved module's existing test; add one camera-follow test that reads from the table.
- **Files:** src/render/camera.js, src/render/shipPitchPresentation.js, src/render/vfx.js, src/render/vfx/doctrineTellVfx.js, src/render/vfx/kit/powerFx.js, src/render/vfx/tetherCableEventMethods.js, src/render/partsLibrary.js, src/render/representativeCombatActors.js, src/render/renderer.js. **Lane:** render
- **Deletes:** The render-side calls into representativeCombatActors.js.
- **Done means on:** Same call sites, one reader.
- **Check:** `node --test test/camera-framing.test.mjs test/presented-reader.test.mjs`.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-presented-reader
- **Wave:** 1
