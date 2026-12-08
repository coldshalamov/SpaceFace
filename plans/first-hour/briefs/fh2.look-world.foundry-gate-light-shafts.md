# fh2-look-world-foundry-gate-light-shafts: The hall has air: shafts of light from the gate that thicken in a fight

- **Player gets:** The gate lets in angled warm shafts that thicken where smoke and sparks pass; furnace heat shimmers above the mouths.
- **Feel / skill / environment:** Feel: a vast working room with weather of its own. Skill: shafts show open lanes and where heat is building. Environment: the light is a real source, not a sprite.
- **Design call:**
  - Premise corrected: the keep list's "light shafts" are not in the code at HEAD (`git grep` finds none in the Foundry). What exists is the lift-shaft glow in `foundryLevelArchitecture.js` (about line 311, "the lift shaft's glow at the back of the bay") plus baked gate pools and lamp cards. This job builds real shafts; the glow stays as the source and is not duplicated.
  - A screen-space analytic scattering pass at quarter resolution: 8 jittered steps per pixel along the view ray against the gate cone and furnace mouths, density from height falloff plus slow noise, blue-noise dithered, upsampled with the CAS pass in the graph. Same cost on every tier (quarter resolution, 8 steps); it is part of the hall, never a switch that flips during play.
  - Lands only after `render-frame.post-graph-default` makes the render graph the one pipeline on every tier, so Low and Medium rounds get it too; a pass that exists only on High is not done.
  - Density grid: 16x16 particle-count texture from the GPU pool, updated once per frame, so it depends on the pool families job.
- **Build:**
  1. `src/render/post/hallShafts.js` (pass factory: uniforms, fragment shader, grid texture).
  2. Register from `foundrySet.js` through the graph registration the other arena passes use.
  3. `test/hall-shafts.test.mjs`: registers for the Foundry on every tier, step and resolution constants, grid fills from pool counts.
  4. Shoot `foundry-r1-t100`; open it; shafts visible, not washing the frame.
- **Files:** `src/render/post/hallShafts.js` (new), `src/render/post/spaceRenderGraph.js` (registration hunk), `src/render/arenaSets/foundrySet.js` (mount hunk), `test/hall-shafts.test.mjs` (new). **Lane:** render
- **Deletes:** Any gate glow card the still shows duplicating the shafts (name it in the report; the lift-shaft glow geometry stays).
- **Done means on:** Every Foundry round, every tier. No flag.
- **Check:** Own-tree `node --test test/hall-shafts.test.mjs`; one still. Frame cost is carried by `fh2-look-world-frame-cost-ledger`'s draw and pass count test; the lead takes GPU time once per batch.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-frame-cost-ledger, fh2-look-world-foundry-light-splat-sources, fh2-look-world-particle-pool-spark-ember-families, render-frame.post-graph-default
- **Wave:** 4
