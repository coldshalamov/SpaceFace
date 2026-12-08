# fh2-look-bodies-hostile-rim-and-value: Dark enemy hulls get a value floor and a warm rim so they never read as specks

- **Player gets:** Wasps and other small hostiles keep a readable lit edge at play zoom and inside bullet time.
- **Feel / skill / environment:** Feel: threats pop off black space. Skill: spot the one dangerous hull in a crowd. Environment: the rim comes from the key light direction, not a ring.
- **Design call:**
  - Advisor call 1: "Enemy readability: try a tighter Swarm base zoom first (render only, two stills). Rescale hulls only if that fails." This job is therefore judged against the POST-ZOOM still: it depends on fh2-look-bodies-swarm-base-zoom, shoots foundry-r12-t700 after it, and is kept only if the smallest hostile (the Wasp) is still under about 40 px wide there; if it already reads at 40 px or more, shrink the rim to 0.2 and keep only the albedo floor.
  - Numbers: hostile primary paint gets a linear albedo floor of 0.14 (luminance about 0.18 after the lit pipeline); a warm fresnel rim 0xff6a2a with strength by weight class: light 0.35, medium 0.30, heavy and boss 0.22 (bigger hulls need less).
  - Hostile hulls only, in the shader through the clone flag set by hostile-warm-trims (material.userData.sfHostile = true on the hostile clone). Never on friendly, civil or player hulls; the player already has the brightest rim (og.player-ship-readable).
  - Implemented as two uniforms on the existing illustratedSurface hook: sfHostileRim (vec4, rgb + strength) and sfAlbedoFloor (float), applied in the diffuse and emissive blocks.
- **Build:**
1. illustratedSurface.js: the two uniforms and their blocks; defaults leave non-hostile materials bit-identical.
2. Set them from the hostile clone's userData in partsLibrary-side clone creation (the hostile-warm-trims site; the hostile-warm-trims job exposes the flag, this job reads it in the shader hook only).
3. Add a line-up still of the eight job kinds at play zoom to world-stills.mjs; open it after the zoom job landed.
- **Files:** src/render/illustratedSurface.js, scripts/engine/world-stills.mjs, test/hostile-rim-value.test.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Always on for hostiles.
- **Check:** node --test test/hostile-rim-value.test.mjs; open the post-zoom line-up PNG.
- **Budget:** 65 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-hostile-warm-trims, fh2-look-bodies-swarm-base-zoom
- **Wave:** 2
