# fh2-look-world-foundry-light-splat-masking: Light pools stop at walls, and walls meet the floor with a dark foot

- **Player gets:** A blast on one side of a wall no longer lights the plate on the other side; each wall base has a dark foot skirt and a lit edge band, so the hall has depth.
- **Feel / skill / environment:** Feel: a hall with rooms and corners. Skill: a master reads what is behind a wall by what its light does not cross. Environment: walls are the shapes the light respects.
- **Design call:**
  - One masking system: the GPU occupancy mask already in `foundryStoredLightMaterial.js` (it multiplies the event splat by `1 - foundryOcc(...).r`). No CPU ray-march path is added. What is missing is line of sight: a pool must not cross a wall from a source on the far side. Do it in the shader by sampling the occupancy texture at 4 steps along the segment from the source to the shaded texel (source position as a uniform array, the existing event slots), taking the maximum occupancy; or by baking the same test into the splat write. Pick the shader version.
  - Geometry rows kept from the earlier design: a wall edge band (0.6 WU lit strip on the wall top edge) and a foot skirt (1.2 WU dark quad at the wall base), added as rows in `foundryLevelArchitecture.js`. Wall heights are unchanged.
  - Bake rule: this job changes hall geometry, so the last build step is `npm run bake:foundry-light` followed by `node scripts/bake-foundry-light.mjs --check`; both bake files are in Files.
- **Build:**
  1. Add the line-of-sight occupancy sample to the event splat term in `foundryStoredLightMaterial.js`; keep `foundryEventLight.js` supplying source positions only.
  2. Add the edge band and foot skirt rows in `foundryLevelArchitecture.js`.
  3. Tests in `test/foundry-lit-hall.test.mjs`: T6 a source on one side of a solid contributes zero on the far side (CPU twin of the shader function exported from `foundryOccupancy.js` for the test); T7 wall heights equal the exported constants.
  4. `npm run bake:foundry-light`, then `--check`.
  5. Shoot `foundry-r12-t700`; open it; pools stop at walls.
- **Files:** `src/render/arenaSets/foundryStoredLightMaterial.js`, `src/render/arenaSets/foundryEventLight.js`, `src/render/arenaSets/foundryLevelArchitecture.js`, `src/render/arenaSets/foundryOccupancy.js`, `assets/background/foundry-light-bake.bin`, `assets/background/foundry-light-bake.json`, `test/foundry-lit-hall.test.mjs`, `test/foundry-event-light.test.mjs`. **Lane:** render
- **Deletes:** Any unmasked splat path; nothing else.
- **Done means on:** Every Foundry round.
- **Check:** Own-tree `node --test test/foundry-lit-hall.test.mjs test/foundry-event-light.test.mjs`; `node scripts/bake-foundry-light.mjs --check`; one still.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-foundry-light-splat-hdr-lit-deck
- **Wave:** 2
