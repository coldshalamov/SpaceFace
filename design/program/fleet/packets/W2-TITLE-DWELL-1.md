# W2-TITLE-DWELL-1 — the title's warm-up work comes in small slices: the plume noise bakes in slabs, and the global pipeline warm yields between its parts

Seat: Claude builder (render lane; touches only the four files below). The design call is made below. Build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: the title screen hitches while it looks finished. A cloud test machine measured one 1850 ms frame at 10 s, with the doors already on screen. Part of the cause is warm-up work done in one blocking piece while the title is up:
- the thruster plume's 64³ noise volume bakes in one ~150 ms synchronous call, the first time any plume is made;
- the global pipeline warm builds every warm-up group, including the whole VFX salvo (~240 lines of mesh and material construction), in one task before its first yield.

After this change:
- the plume volume bakes in z-slabs of about 2 ms, awaited by the warm before the salvo, so no frame pays for it;
- the incremental global warm yields to the main thread between each warm-up group;
- the VFX salvo is a list of labelled sections, with a yield between sections.

The bytes baked and the programs warmed are exactly the same as today. This is step 1 of the title dwell work. Step 2 (one dwell-lane runner that owns all title warm work, started by an explicit title-interactive callback) follows once the image-encoding job has landed in `main.js`.

Number:
- Longest synchronous plume-bake task: ~150 ms → ≤ 4 ms.
- Synchronous plume bakes on the warm path: 1 → 0.
- Warm-up groups built between yields in the incremental global warm: all (~10 plus the salvo) → 1.

Budget: 90 minutes.

## Why (lines on HEAD; re-find them with `git grep -n` before editing)
- `src/render/thruster/volume/plumeNoiseVolume.js`:
  - `bakeVolumeTexture` (~182-240) runs three full passes over 64³ in one call: the fbm potentials, `bakeCurlInto`, and `ridgedFilament`.
  - `acquirePlumeNoiseVolume` (~250) calls it on first use.
  - `releasePlumeNoiseVolume` (~256-262) disposes it at refcount 0, so a mode change that drops every plume pays the 150 ms bake again on the next plume.
  - `src/render/thruster/systems/volumetricPlume.js:112` acquires it, and `:165` releases it.
- `src/render/precompile.js` (~453-478): the `includeGlobalPipelines` block builds `addWeaponProjectileWarmup`, `addBeamWarmup`, the canopy, opaque and canonical groups, the bomb, late-world, common-rock and optic-cell groups, then `createVfxPrecompileSalvo()` (`src/render/vfx.js:~17998`) and `addShipAuxPipelineWarmup`. All of this runs synchronously, with only the two payload `await`s in between, before `preparePipelines`. The per-ship loop above it already yields per ship when `incremental` is set.

## Build (the design call; do not redesign it)
1. **Plume bake as one slab generator with two drivers.**
   - Refactor the bake into `function* plumeBakeSlabs(n)`. It allocates the arrays, then yields after each z-slab of each pass:
     - potentials;
     - curl, using `bakeCurlInto` with a z-range;
     - filaments.
   - Finally it yields the `Uint8Array`. The arithmetic and iteration order stay identical, so the bytes are identical.
   - `export function ensurePlumeNoiseVolume({ now, yieldToMain, sliceMs = 2 } = {})` returns one shared promise. It drives the generator, yielding to the main thread whenever a slice has run `sliceMs`, then wraps the bytes in the texture (same settings as today) and stores it as the shared texture.
   - `acquirePlumeNoiseVolume` keeps its signature:
     - if the texture is ready, it returns it;
     - if not, it drains the same generator synchronously to completion. That is the only sync path, kept for tests and any plume made before the warm. It counts the case in `inspectPlumeNoiseVolume().syncBakes`.
   - The texture is kept for the session. `releasePlumeNoiseVolume` only decrements the count and never disposes, so a re-entry never re-bakes. Say this in a one-line comment.
2. **Precompile awaits it.** In the `includeGlobalPipelines` block of `precompile.js`, `await ensurePlumeNoiseVolume({ yieldToMain })` beside the `GAS/DENSITY` payload await, before the salvo is built. Use the same `yieldToMain` this file already uses.
3. **Global warm yields.** When `incremental` is set, `await yieldToMain()` after each `add…Warmup(…)` call and after the salvo. When it is not set, nothing changes.
4. **The VFX salvo as sections.**
   - Restructure `createVfxPrecompileSalvo` in `vfx.js` into a module-level ordered array `VFX_SALVO_SECTIONS = [{ label, build(group, ctx) }]`.
   - Split along the salvo's existing groupings: explosions and rupture, trails and streaks, beams, gas, lights, and so on. Use whatever natural seams the code has. Aim for 6-10 sections.
   - `createVfxPrecompileSalvo(opts)` keeps its signature and builds every section in order, synchronously (the scripts and tests call it that way).
   - Add `export async function buildVfxPrecompileSalvoSliced(opts, yieldToMain)`. It builds the same sections into the same group, with an `await yieldToMain()` between sections. `precompile.js` uses it on the incremental path.
   - Both drivers loop over the one section list. The children, names and order of the resulting group must be identical either way.

**Not in this job:**
- `main.js`, `renderer.js`, `uiRoot.js` and `bootScheduler.js` (step 2);
- `canvasTextureStore.js`, which W2-CANVAS-ENCODE owns;
- bloom;
- `programBinaryCache.js`.

## Checks
- New `test/plume-noise-volume-sliced.test.mjs`. Assert:
  - the sliced bake's bytes are byte-identical to a reference produced by today's `bakeVolumeTexture` logic (copy today's function into the test as the reference, or capture a SHA-256 of today's bytes before your change and pin it);
  - `ensurePlumeNoiseVolume` with a fake clock never runs a slice over its budget plus one slab;
  - after `ensure…`, `acquire…` does no bake (`syncBakes` stays 0);
  - `release` to refcount 0 then `acquire` again does not re-bake.
- Salvo: a test that `createVfxPrecompileSalvo()` and `buildVfxPrecompileSalvoSliced(…, async () => {})` produce groups with identical child names, types and order. Put it in an existing salvo test if one fits: `git grep -ln createVfxPrecompileSalvo test`.
- Run through the watchdog only, at most 8 files per call:
  `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
  - Run the new tests, `test/kestrel-production-thruster-bind.test.mjs`, `test/trail-streak-instancing.test.mjs` and `test/explosion-rupture.test.mjs`.
  - Also run every test `git grep -ln "precompile\|plumeNoiseVolume\|volumetricPlume" test` lists, 8 per call.
  - Anything red must be red on HEAD too (prove it by swapping the HEAD file in, then restoring and verifying with `git diff --stat`), or be fixed.
- `node --check` on every touched file.
- `npm run -s check:sim` must print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (render-only change).
- No game boots and no captures.

## Report
Lead with done or not done. Give the commit sha(s), the salvo's section labels, and anything unverified.
