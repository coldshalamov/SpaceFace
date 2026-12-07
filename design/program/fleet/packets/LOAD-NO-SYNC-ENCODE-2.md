# LOAD-NO-SYNC-ENCODE-2 — the Adventure load stops spending ~4.8 s encoding images on the main thread

Seat: DeepSeek (OpenCode). Build it, test it, commit by exact paths. Do not push.

Changes: a real-GPU trace of the Adventure New Game load (issue #1353, build f70c38ac855) shows
**4,846 ms of synchronous `toDataURL`** on the main thread inside the load window, plus
`makeHullNormalMap` (`src/render/canvasTextures.js:~402`) at 312 ms. Commit 9ffc0c6a000 already moved
the canvas-texture store's own PNG encodes off the load (`src/render/canvasTextureStore.js` queue,
drained only on title/station/pause), so these 4.8 s come from somewhere else.

The prime suspect (verify it; do not assume): Three.js `Material.copy()` and `Object3D.copy()` deep-clone
`userData` with `JSON.parse(JSON.stringify(userData))`. When `userData` holds a `THREE.Texture` (or an
object reaching one), `JSON.stringify` calls `Texture.toJSON` → `Source.toJSON` →
`ImageUtils.getDataURL(image)` → `canvas.toDataURL()` — a full PNG encode of every canvas texture, on
every clone. `src/render/materialClone.js` already works around this for its own clone path
(`projectTextureUserData`), which proves the trap is real in this codebase. Other `.clone()` /
`.copy()` callers on materials and meshes do not go through it.

Number:
- Synchronous `toDataURL` calls reachable from a material/mesh clone during a world load: today
  unknown (trace says 4.8 s) → 0.
- `makeHullNormalMap` main-thread time during load: 312 ms → baked once per distinct key and reused
  (if it is already cached per key, say so and leave it).

Budget: 90 minutes.

## Build
1. Find every path from the load to `toDataURL`: `git grep -n "\.clone()\|\.copy(" -- src/render` for
   materials and meshes whose `userData` can hold a texture; `git grep -n "userData\.[a-zA-Z]*\s*=.*[Tt]ex"`;
   any `JSON.stringify` of render objects; `three` `toJSON` callers. List them with path:line.
2. Fix it at the root, ONE way for the whole renderer (the owner's rule: one good system, not a patch per
   site). Preferred: textures never live in `userData`; move them to a typed side table (a `WeakMap`
   keyed by material/mesh) or a non-enumerable property, and move every reader over. If that is too wide
   for the budget, route every material/mesh clone in `src/render` through the one helper in
   `materialClone.js` (extend it to meshes) and delete the ad-hoc clones. Say which you chose and why.
3. A focused `node --test` file: build a material and a mesh whose state includes a canvas-backed
   texture (a fake canvas object whose `toDataURL` throws or counts), clone them the way the renderer
   does, and assert `toDataURL` is never called and the clone still shares the same texture object.
4. `makeHullNormalMap`: check it is memoised per key; if not, memoise it (same bytes).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <your test> <tests for files you touched>` (at most 8 test files per call).
- the 47-A hash compare under the machine lock, `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2` (once with `--own=` empty for the base, once with your files; compare the hashes; never the 20-repeat check:sim, which starved the machine 12-07 and is red until the golden re-record) must stay exit 0 (render-only change; no replay may move).
- No game boots.

## Do not touch
`src/systems/input.js`, `src/core/*`, `src/render/vfx.js`, `src/render/telekinesisVfx.js`, `src/render/bloom.js`,
`src/render/renderer.js` beyond the minimal reader move, `src/ui/**` (other builders are in them now).
If the fix needs one of them, stop at the edge and say exactly what change it needs in the receipt.
