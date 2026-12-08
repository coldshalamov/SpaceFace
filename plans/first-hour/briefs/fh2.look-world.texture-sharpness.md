# fh2-look-world-texture-sharpness: Deck, hull and rock textures stay crisp at grazing angles

- **Player gets:** Plate seams, hull panel lines and stencils stay sharp across the screen instead of smearing toward the horizon of the camera tilt, at both 720p and 1080p.
- **Feel / skill / environment:** Feel: a crisp, hand-built look. Skill: readable stencils at distance. Environment: floors and hulls carry the paint the player reads.
- **Design call:**
  - The sharp-720p work landed (CAS reconstructs every preset below display size); the residue is texture filtering: decks, hull textures and rocks set anisotropy 2 to 4 by hand. A shipping game asks for 8 and lets the driver clamp.
  - One exported constant `ANISOTROPY_MAX = 8` in `src/render/canvasTextureStore.js`, no renderer argument: three.js already clamps `texture.anisotropy` to the device maximum when it uploads (`setTextureParameters` uses `Math.min(anisotropy, capabilities.getMaxAnisotropy())`), so the constant needs no capability query at build time and never changes at runtime (owner rule: no runtime adaptive quality).
  - Hand-set sites at HEAD (all moved): `foundrySet.js` 1164 (4), `foundryTallyBoard.js` 45 (4), `spaceArenaKit.js` 123 (4), `asteroidInteriorPreview.js` 69 (4), `canvasTextures.js` 31 (default param 4), `creatureSkinLibrary.js` 65 (4), `rockFamilyLibrary.js` 46 (4), `planetSiteVisual.js` 126 (4), `combat/flipbookSprites.js` 46 (2, left at 2: tiny billboards), and the sites already at 8 (`illustratedStencils.js`, `livingHullPresentation.js`, `planetDetailLibrary.js`, `rockSurfaceLibrary.js`, `rockTriplanar.js`) switch to the constant so the number lives in one place. `floorMarks.js` keeps its 1 to 8 clamp parameter and passes the constant by default. `precompile.js` (anisotropy 1 on warm-up material copies) is not a texture setting and is untouched.
- **Build:**
  1. Add the constant to `canvasTextureStore.js`; replace the literals at the sites above.
  2. `test/texture-anisotropy.test.mjs` (new): the constant is 8; each listed file contains no `anisotropy = <number literal>` except the flipbook 2 (an explicit allow row).
  3. Compare `foundry-r12-t300` at 1920x1080 before and after; open both.
- **Files:** `src/render/canvasTextureStore.js`, `src/render/canvasTextures.js`, `src/render/arenaSets/foundrySet.js` (one line), `src/render/arenaSets/foundryTallyBoard.js`, `src/render/arenaSets/spaceArenaKit.js`, `src/render/asteroidInteriorPreview.js`, `src/render/creatureSkinLibrary.js`, `src/render/rockFamilyLibrary.js`, `src/render/planetSiteVisual.js`, `src/render/illustratedStencils.js`, `src/render/livingHullPresentation.js`, `src/render/planetDetailLibrary.js`, `src/render/rockSurfaceLibrary.js`, `src/render/rockTriplanar.js`, `src/render/floorMarks.js` (default param only), `test/texture-anisotropy.test.mjs` (new). **Lane:** render
- **Deletes:** The hand-set anisotropy literals.
- **Done means on:** Every texture in every mode.
- **Check:** Own-tree `node --test test/texture-anisotropy.test.mjs`; one before and after still pair opened by eye.
- **Budget:** 40 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 2
