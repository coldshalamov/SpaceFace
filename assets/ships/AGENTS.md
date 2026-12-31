# Ships and places

[Forge](../../tools/blender/forge/FORGE.md) builds whole ships. [Fleet entries](../../tools/blender/forge/fleet.json)
map previews to live bodies. [Publishing](../../tools/blender/forge/publish.mjs)
handles the pipeline below. For a close look, try
`node scripts/fleet-look.mjs --file=<file> --views=inspect,close,top`.

## Tracing a missing model

1. In `parts/wholeships/`, player hulls have one file per LOD. NPCs have named LOD meshes in one file.
   `spacefaceAsset.assetId` matches the pilot's `runtimeAssetId` and `src/render/partsLibrary.js`.
2. `node scripts/check-parts-manifest.mjs --sync` refreshes geometry and sockets.
3. `node scripts/build-sg04-release-assets.mjs --no-clean --only wholeship_<file>` rebuilds the release copy.
4. `node scripts/refresh-render-package-pilots.mjs --only=<key>` then
   `node scripts/build-render-package-pilots.mjs --only=<key>` rebuild the runtime package
   and `src/render/assetIndex.json`. `npm run check:release-manifest-pins` checks that the pins
   match the packages. A neighbour's uncommitted rebuild can change that result.
5. `node scripts/model-truth-census.mjs --only=<id> --update-selected` updates one census row.
   `--append-selected` adds a new one.

Places, stations and props still have their own builders. Try `--files=places/<file>.glb` in `scripts/fleet-look.mjs`.
