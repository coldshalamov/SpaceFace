# fh2-engine-render-static-matrices-freeze: Still scenery stops being re-transformed every frame

- **Player gets:** The Foundry hall and station dressing cost less every frame.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Absorbs `ovh.freeze-static-scene`: 257 composed creation sites never move; set `matrixAutoUpdate = false` and `updateMatrix()` once after placement, through one helper `freezeStatic(object)` in a new `src/render/staticFreeze.js`. Apply to the sites found by `git grep -n "scene.add\|group.add" -- src/render/asteroidInteriorPreview.js src/render/arenaSets`.
- Never freeze anything that animates; pinned by a test over names in the closed list.
- Foundry limit: changes to `arenaSets/foundrySet.js` are limited to marking nodes static (`matrixAutoUpdate = false` after one update); no geometry, material, position or ordering change. The Foundry is on the keep list. Required: a Foundry hall still before and after that is pixel-identical (image diff in the test); any difference reverts the foundrySet hunk.
- **Build:**
1. Add the helper and apply to arena sets and station static dressing.
2. Test that the helper marks matrix and world matrix once.
- **Files:** src/render/staticFreeze.js (new), src/render/asteroidInteriorPreview.js, src/render/arenaSets/foundrySet.js, test/static-freeze.test.mjs (new). **Lane:** render
- **Deletes:** None.
- **Done means on:** Always.
- **Check:** `node --test test/static-freeze.test.mjs test/foundry-render-set.test.mjs`.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 3
