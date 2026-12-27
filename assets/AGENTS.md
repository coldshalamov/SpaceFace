# Game assets

The [parts manifest](ships/parts/parts_manifest.json) records accepted models. The release
build packages them and [partsLibrary.js](../src/render/partsLibrary.js) selects them.
A visible ship can be a procedural fallback. `getAuthoredAssetDiagnostic` tells you which loaded.

Consider `check:asset-reachability` for bundle coverage or `check:assets:live` for Chrome.
`concept/` holds references only. Outside art needs a source and licence.

[Forge graphics](../.claude/skills/forge-graphics/SKILL.md) covers building and previewing models.
For a plasticky finish or blocky shape, try [form and materials](../.grok/skills/spaceface-blender-material-truth/SKILL.md).
Batching, LOD, compression and culling can save frame time without simplifying the art.
