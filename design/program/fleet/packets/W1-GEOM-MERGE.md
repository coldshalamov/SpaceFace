# W1-GEOM-MERGE — wrecks never print a geometry error

Seat: zcode or DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: every runtime and load-time geometry merge in `src/render` goes through one helper that checks attribute layouts first, so Three's `mergeGeometries` is never called on mismatched inputs.
Number: direct `mergeGeometries(` call sites in `src/render` outside the helper: several today → 0; the `make sure "uv" attribute exists` console error on a wreck merge → gone.
Budget: 2 hours.

## Why (playtest 1324, finding 9; read `.devshots/codex/deep-review/research/playtest-roots-1324.md` Finding 9 first)
`consolidateWreckDrawCalls` merges wreck child meshes by material with no layout check (`src/render/visualFactory.js:6409-6445`, merge at `:6429`); `scenarioProps47a.mergeStaticMeshes` (`src/render/scenarioProps47a.js:153`) and `bodyArchetypes.mergeStaticParts` (`src/render/instanceLayer/bodyArchetypes.js:747`) do the same. `partsLibrary` has a private guard (`canMergeStaticBatchGeometries`, `src/render/partsLibrary.js:16899`).

## Build (the design call)
1. New `src/render/geometryMerge.js` exporting `mergeCompatibleGeometries(geometries, { useGroups } = {})`: it compares every input's attribute set (names, itemSize, normalized, array type) and index presence. If the only mismatch is a missing `uv` (itemSize 2), it adds a zero-filled `uv` to the inputs that lack it, then merges. If any other mismatch remains, it returns `null` WITHOUT calling Three. Otherwise it calls Three's `mergeGeometries` and returns the result.
2. Route every `mergeGeometries(` call in `src/render` through it, keeping each site's existing fallback when the result is `null`. Move `partsLibrary`'s private guard into the helper (delete the duplicate; `partsLibrary` calls the helper).
3. No change to what gets merged or when (removing runtime merges entirely is a later render job).
Files: `src/render/geometryMerge.js` (new), `src/render/visualFactory.js`, `src/render/scenarioProps47a.js`, `src/render/instanceLayer/bodyArchetypes.js`, `src/render/partsLibrary.js`, and any other `src/render` file `git grep -n "mergeGeometries(" -- src/render` lists.

## Checks
- New `node --test` file: two BufferGeometries, one with `uv` and one without → non-null merged geometry with a `uv` attribute and the right vertex count; mismatched `normal` itemSize → `null`, and a stubbed `console.error` is never called.
- `git grep -n "mergeGeometries(" -- src/render` shows only the helper.
- `node --test` on existing tests importing the changed files; `node --check` on changed files.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the files named. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
