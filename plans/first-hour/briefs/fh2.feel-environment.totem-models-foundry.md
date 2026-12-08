# fh2-feel-environment-totem-models-foundry: The coil and the brazier are real objects, not procedural drums

- **Player gets:** The Arc Coil is Madame Kiln's forge capacitor: a squat riveted steel drum wound in copper with one blue-white core band, a stencilled warning plate and a chipped tag. The Fire Brazier is a cast bowl on a welded cradle with a glowing rim. Both look like part of the Foundry, built by the same hands as the crates.
- **Feel / skill / environment:** Feel: hand-made industrial, loud and slightly dangerous (the punk drift: one spray tag per object at most). Skill: the silhouette reads at 30 px so a new pilot learns "that is the thing to rope". Environment: both are the Foundry's own equipment, not alien pickups.
- **Design call:**
  - All 3D goes to the assets lane (the agy art seats are out of credits). Follow `docs/visual-assets/README.md` and the forge-graphics skill: one pipeline, Blender, GLB, manifest row, no new gates.
  - Match `ARC_COIL.look` (bodyColor 0x2b3036, copperColor 0xb4693a, coreColor 0x86ccff, height 30) and `FIRE_BRAZIER.look` (rim 0xff7a1a, three flame anchors). Collision radius stays 24 (data, not model). About 48 WU across, under 3,000 triangles each, one material atlas shared with the Foundry kit, emissive only on the core band and the brazier rim (every glow has a source).
  - This job is assets-only: two GLBs and their manifest rows. It edits no render code. The loader swap and the deletion of the procedural builders belong to the render job `fh2-feel-environment-totem-glb-loader`, which runs after this and after every other writer on the VFX files, so no two lanes meet in `hazardArcVfx.js` or `hazardFireVfx.js`.
  - Priority: the owner's call, stated so nobody mistakes it for the lead's. Real objects instead of procedural drums is the "rebuild props" direction advisor call 2 steers away from, and the coil is 48 WU on screen, so this sits below the machines-catch-throws, hazard-markings and first-frame work (wave 4, player value 3). It ships only if the lane has room; the procedural drum is a good shipped look in the meantime.
  - No torus or ring geometry: the coil drum is a banded cylinder.
- **Build:**
  1. Model the two objects in Blender (drum with copper winding, core band, warning plate, cradle, bowl), bake the worn-steel material into the Foundry kit atlas, export GLB, add manifest rows.
  2. Shoot a lab still of each beside a Foundry crate for scale and open it; judge silhouette at 30 px and the glow source.
- **Files:** `assets/ships/release/parts/hazard-totems/arc-coil.glb` (new), `assets/ships/release/parts/hazard-totems/fire-brazier.glb` (new), `assets/ships/release/release_manifest.json`. Read only: `src/render/vfx/hazardArcVfx.js`, `src/render/vfx/hazardFireVfx.js`, `docs/visual-assets/README.md`, `.claude/skills/forge-graphics/SKILL.md`, `src/data/hazardTotems.js`. **Lane:** assets
- **Deletes:** Nothing here (the procedural builders go with the loader job in the same wave).
- **Done means on:** The two GLBs ship in the release manifest; a player meets them when `fh2-feel-environment-totem-glb-loader` lands in the same wave, with no fallback arm kept. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** world-stills lab still of both objects; node --test on the hazard vfx and release manifest tests (git grep -l -E "hazardArcVfx|release_manifest" -- test). Never a game boot.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 4
