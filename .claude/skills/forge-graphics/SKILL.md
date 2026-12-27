---
name: forge-graphics
description: Build, inspect or publish SpaceFace Forge models and refresh the HUD silhouettes and posters derived from player hulls.
---

# Forge graphics

At chase distance, can you tell which end is dangerous and what the ship does?
A tug's winch can define its silhouette. For a station, a lit window beside a bay
can do more for scale than another bank of panels.

[Forge](../../../tools/blender/forge/FORGE.md) covers the kit. Examples in
[ships/](../../../tools/blender/forge/ships/) include `kestrel.py` for pinned sockets,
`warden.py` for large hulls and `place_station_refinery.py` for trusses.

## Seeing the result

For a preview from the repository root, try

```sh
blender -b --python tools/blender/forge/ships/<id>.py
node scripts/fleet-look.mjs --file=assets/ships/forge/preview/<file>.glb --views=chase,close,inspect
```

[Fleet entries](../../../tools/blender/forge/fleet.json) map IDs to file names.
`fleet-look` handles its own game lock. Its PNGs in `.devshots/fleet-look/` show the
runtime lighting and materials. `chase` shows the silhouette, `close` reveals finish
problems and `place` frames a large structure.

## Common surprises

- Blender uses +X nose, +Y port and +Z up. glTF maps them as `(x, z, -y)`.
  For a Blender import, the source GLB lives under `assets/ships/parts/`.
- Clear coat catches bevels. Broad lamps bloom into fog. Thin strips and `glow_warm`
  windows hold their shape. For plastic-looking parts, consider
  [form and materials](../../../.grok/skills/spaceface-blender-material-truth/SKILL.md).
- `band()` cuts the entire part. A separate collar can keep an inset off a dense bevel.
  A place with paint variants still needs base `paint` for `Material_Hull`.
- Existing place sockets can come from the live body. A new place can declare
  `new_place`, `socket_names` and `socket(...)`. Its manifest row, `PLACE_FILES` entry
  and render pilot connect the model to the game. [Chart registration](../../../src/data/PLACE_REGISTRATION.md)
  handles navigation.

## When the model is going into the game

`node tools/blender/forge/publish.mjs <id>` exports a registered body, builds its
release and refreshes the affected packages. More IDs can share a run.
Concurrent publishes can overwrite shared manifests. The census includes collision
dimensions, so `--skip-census` suits material or lower-LOD changes that leave size intact.
[Package troubleshooting](../../../assets/ships/AGENTS.md) covers mismatched pins.

For a changed player outline, `tools/blender/forge/silhouettes.py` prints
`SILHOUETTES_JSON` for `src/data/shipSilhouettes.js`. Posters use
`node scripts/fleet/game-lock.mjs run -- node tools/art/render_hull_posters.mjs ship_<id>`.
`--write-posters-js` updates the view list for a new hull.
