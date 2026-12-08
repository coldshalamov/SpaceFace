# fh2-feel-environment-totem-glb-loader: The totems render from their real models and the procedural drums go

- **Player gets:** The coil, brazier, Gravity Core and Heat Core appear as the authored models, with their arcs, flames, dust and shimmer on top.
- **Feel / skill / environment:** Feel: hand-made industrial objects. Skill: the silhouette reads at 30 px. Environment: equipment belongs to its room.
- **Design call:**
  - Render-lane only: the GLBs come from `fh2-feel-environment-totem-models-foundry` and `-space` (assets lane). This job is the single writer of the loader swap in the VFX files, after every other job that edits them (`totem-floor-read`, `totem-read-space`), so no two lanes or jobs meet there.
  - One loader path by kind id for all four kinds; the procedural builders are deleted in the same change, no fallback arm.
- **Build:**
  1. Load each kind's GLB by kind id in `hazardArcVfx.js` (registry) and `hazardFireVfx.js`; register prewarm groups so no compile lands in flight.
  2. Delete the procedural coil drum, brazier body and the space-kind stand-ins.
  3. Shoot a lab still of the four kinds beside a crate and a rock; open and judge.
- **Files:** `src/render/vfx/hazardArcVfx.js`, `src/render/vfx/hazardFireVfx.js`, `src/render/vfx/hazardGravityVfx.js`, `src/render/vfx/hazardHeatVfx.js`. Read only: `assets/ships/release/release_manifest.json`, `src/data/hazardTotems.js`. **Lane:** render
- **Deletes:** The procedural coil drum, brazier body and space-kind stand-in builders.
- **Done means on:** All four totems render from shipped GLBs on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** world-stills lab still of the four; node --test on the hazard vfx and release manifest tests (git grep -l -E "hazardArcVfx|release_manifest" -- test). Never a game boot.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totem-models-foundry, fh2-feel-environment-totem-models-space, fh2-feel-environment-totem-read-space, fh2-feel-environment-totem-floor-read
- **Wave:** 5
