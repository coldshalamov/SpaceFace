# fh2-feel-environment-totem-models-space: The Gravity Core and Heat Core look like what they are

- **Player gets:** The Gravity Core is a dark, pitted chunk of dense matter held in a cracked containment cage, with a dim white seam where it is hottest. The Heat Core is a salvaged reactor core in a blackened frame, glowing orange from inside.
- **Feel / skill / environment:** Feel: each reads as a thing someone made and broke, in the same hand-made industrial voice as the rest. Skill: the silhouettes are distinct from rocks at 30 px, so a new pilot learns the shape. Environment: the objects carry their room's law on their skin (cage cracks, frost on the cold side).
- **Design call:**
  - All 3D goes to the assets lane; same pipeline and rules as the Foundry totem models job (one material atlas, under 3,000 triangles, emissive only at the seam and the core, no torus or ring geometry).
  - Gravity Core: about 40 WU across, matte very dark pitted core, three bent cage struts, one white-blue seam. Heat Core: about 44 WU across, a squat reactor drum in a scorched frame, orange emissive core, frost on its shaded side.
  - Assets-only: GLBs and manifest rows. The loader hook for the two new kinds belongs to `fh2-feel-environment-totem-glb-loader` (render lane), so this job edits no render file. Lower priority than the Foundry machine and stencil work (the owner's call, wave 4, player value 3).
- **Build:**
  1. Model, bake, export, add manifest rows.
  2. Shoot lab stills beside a rock and a coil for scale and silhouette; open and judge.
- **Files:** `assets/ships/release/parts/hazard-totems/gravity-core.glb` (new), `assets/ships/release/parts/hazard-totems/heat-core.glb` (new), `assets/ships/release/release_manifest.json`. Read only: `src/render/vfx/hazardArcVfx.js`, `docs/visual-assets/README.md`, `.claude/skills/forge-graphics/SKILL.md`, `src/data/hazardTotems.js`. **Lane:** assets
- **Deletes:** Nothing here (the procedural stand-ins go with the loader job).
- **Done means on:** The two GLBs ship in the release manifest and render on the ordinary route once `fh2-feel-environment-totem-glb-loader` lands. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** world-stills lab still of both; node --test on release manifest tests (git grep -l release_manifest -- test). Never a game boot.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-space-totem-director
- **Wave:** 4
