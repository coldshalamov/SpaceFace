# assets/ships/ agent notes

Ship/place authoring inputs, release outputs and the manifests that bridge them to runtime. Exact
machine records (`assets/ships/parts/parts_manifest.json`, `assets/ships/release/release_manifest.json`,
`assets/ships/render-packages/pilots.json`, the maps in `src/render/partsLibrary.js`) outrank prose
inventories. Release packaging is described in `docs/systems/platforms.md`.

## Ship bodies: Forge only

Every whole-ship body — player, NPC, traffic, faction variant — is built and published with
`tools/blender/forge/FORGE.md`:

- Blender scripts live under `tools/blender/forge/ships/` and preview into the ignored folder
  `assets/ships/forge/`.
- `scripts/fleet-look.mjs` renders preview views (`--file=` plus `--views=inspect,close,top`).
- `tools/blender/forge/publish.mjs` runs the release tools for one ship: parts GLB → manifest sync →
  release → package → census. `tools/blender/forge/fleet.json` names the live file each forge ship
  replaces.

A GLB is a build output, never hand-edited. Per-ship baked texture sets are not the pipeline. A body
is only known to look right after `scripts/fleet-look.mjs` at chase/close zoom.

## The pipeline, for when something breaks

1. Source: `assets/ships/parts/wholeships/` (player families: one file each for LOD0, LOD1 and LOD2;
   NPC bodies: one file with `LOD0_`, `LOD1_` and `LOD2_` meshes).
2. `node scripts/check-parts-manifest.mjs --sync` refreshes bytes/tris/bounds/sockets rows.
3. `node scripts/build-sg04-release-assets.mjs --no-clean --only wholeship_<file>[,...]` writes the
   release copy (KTX2 + meshopt) and its release-manifest row.
4. `node scripts/refresh-render-package-pilots.mjs --only=<key>` then
   `node scripts/build-render-package-pilots.mjs --only=<key>` rebuild the render package the game
   actually loads and the generated build-time asset index (`src/render/assetIndex.json`, read through
   `src/render/assetIndex.js`).
   A release GLB or `assets/ships/render-packages/pilots.json` change without the recompiled package
   and regenerated index fails the manifest gate (`npm run check:release-manifest-pins`;
   `docs/COMMON_BUGS.md` §15, `docs/VERCEL_DEPLOYMENT.md`). The manifest pins the packages in the
   commit; regenerating it against other uncommitted recompiles breaks the build for every pilot
   pinned early.
5. `node scripts/model-truth-census.mjs --only=<id> --append-selected` for a new model row (or
   `--update-selected` for an existing row) updates only that `src/data/modelTruthCensus.json` row and
   preserves every other row; a full regeneration churns float noise.

The identity (`spacefaceAsset.assetId`) equals the pilot's `runtimeAssetId` and the
`src/render/partsLibrary.js` maps. Generated release metadata is never hand-edited, and a check is
never weakened to ship a body; a check pinning an old body (triangle bands, material names) is
updated to the new body in the same change.

## Places, stations, props

Existing builders stay until Forge covers them. `tools/blender/forge/FORGE.md` is the look bar;
`scripts/fleet-look.mjs --files=places/<file>.glb` renders them.
