# Game assets

The [parts manifest](ships/parts/parts_manifest.json) records accepted models. The release
build packages them and [partsLibrary.js](../src/render/partsLibrary.js) selects them.
A visible ship can be a procedural fallback. `getAuthoredAssetDiagnostic` tells you which loaded.

Consider `check:asset-reachability` for bundle coverage or `check:assets:live` for Chrome.
`concept/` holds references only. Outside art needs a source and licence.

[Forge](../tools/blender/forge/FORGE.md) covers models. For performance, consider batching,
LOD, compression and culling before simplifying the art.
