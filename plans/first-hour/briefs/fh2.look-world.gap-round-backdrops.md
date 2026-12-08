# fh2-gap-round-backdrops: Each Foundry round opens onto a different vista past the wall

- **Player gets:** Round 1 shows distant gantries, round 2 a second forge burning, round 3 a molten sky glow with a crane silhouette.
- **Feel / skill / environment:** Feel: the world is bigger than the room. Skill: none. Environment: the glow tints the arena rim light per round.
- **Design call:** A `backdrop` field per round in arena set data: layered far sprites at 3 parallax depths (0.02, 0.05, 0.1) and one tint colour fed to the rim light. Layers are static textures from existing Foundry set art; no new geometry.
- **Build:** 1. Backdrop data per round. 2. Parallax layer renderer in the arena set. 3. Rim tint hookup. 4. A still per round.
- **Files:** `src/render/arenaSets/foundryStencils.js`, `src/render/arenaSets/foundryStoredLightMaterial.js`, `src/data/swarmArenaLadder.js`, `test/gap-round-backdrops.test.mjs`. **Lane:** render
- **Deletes:** The single static Foundry backdrop.
- **Done means on:** Rounds 1-3 on the default route.
- **Check:** `node --test test/gap-round-backdrops.test.mjs`; `node scripts/engine/world-stills.mjs` Foundry rounds
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-between-rounds-lit-surfaces
- **Wave:** 3
