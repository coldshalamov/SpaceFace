---
name: forge-graphics
description: Build, review, publish or fix any 3D body in SpaceFace (ship, station, prop, landmark) with the Forge kit, or regenerate the interface art derived from the models. Use for "make the graphics better", "this model looks cheap/wrong", new ships/places, graphics backlog rows (GFX-n).
---

# Forge graphics: how to do 3D work in SpaceFace

Read first:
- `tools/blender/forge/FORGE.md` for the look bar and the kit API.
- `design/program/GRAPHICS_PROGRAM.md` §2 for new places, checks and generated files (its backlog is history).

## A loop that works

1. **Design on paper first.** It helps to settle:
   - a five-word idea;
   - the plan silhouette (the camera is a 60° top-down chase);
   - three values (light paint, mid secondary, dark machinery);
   - one identity colour carried in `band()`s;
   - where the lights are.
2. Write `tools/blender/forge/ships/<id>.py`. Copy the structure of a finished file:
   - ships: `hornet.py`, `kestrel.py`
   - big ships: `warden.py`, `leviathan.py`
   - places: `place_cargo_pod_standard.py`
   - stations: `place_station_refinery.py`, `place_station_fab.py` (their local `truss`/`cluster` helpers are worth copying)
   - landmarks: `place_landmark_*.py`
3. Preview: `blender -b --python tools/blender/forge/ships/<id>.py 2>&1 | grep -E "forge\]|Error|Trace"`
4. Render through the live renderer:
   `node scripts/fleet-look.mjs --file=assets/ships/forge/preview/<file>.glb --name=<id> --views=inspect,close,top --out=.devshots/forge-<id>`
   Then **open the PNGs with Read**. `close` is the chase camera at close zoom and is the picture that matters for ships; `inspect` and `top` matter for places.
5. Critique like an art director:
   - floating parts;
   - clipped or z-fighting stripes;
   - blown or muddy values;
   - an unreadable silhouette;
   - too plain or too busy;
   - "a toy block".
   Fix what you see and re-render until it holds up.
6. Publish: `node tools/blender/forge/publish.mjs <id>`. It handles the manifest, the release (KTX2 + meshopt), all render packages and the census.
7. Run the checks in `GRAPHICS_PROGRAM.md` §2.5 that cover what you changed, then commit by path.

## Hard-won facts (each cost hours)

**Colour and look**
- **Colour calibration:** the key light is strong. Author paint at hex channels ≈ 0x30–0x90; `#a69d8a` ivory is the brightest allowed; dark armour is 0x20–0x2c. The Look (`docs/visual-assets/LOOK.md`) shows paint near its authored value with deeper chroma and a clear coat, so judge colour in `fleet-look`, never in Blender.
- **Gloss is automatic; form is yours.** Smooth paint finishes get a clear coat at runtime (sun glint, sky mirror, coloured rim). It only shows on curvature and bevels, so a flat slab looks dead: round it, chamfer it, break it into planes.
- **Lamps bloom.** `glow_*` finishes spill tens of pixels. Thin strips read as neon; broad glow areas read as fog. Window rows are `glow_warm` (lifted least).
- **No noise, ever.** Broadband roughness/normal noise at this camera reads as leather or hammered tin. The shared panel tile (seams, fasteners) supplies the surface. Wear is modelled geometry (a patched plate), not texture.
- **Lights sell scale.** Hundreds of small lit windows, nav red (port, +Y) and green (starboard), an amber beacon. A station without lit windows reads as a toy.
- **Nothing floats.** Every module joins by a truss, arm, spoke, pylon or strut. The chase camera finds every gap.

**Kit mechanics**
- **Blender axes:** +X nose, +Y port, +Z up. glTF is (x, z, −y). Blender (x, y, z) = glTF (X, −Z, Y).
- **Finish variants:** `'paint.rust': '#4a2818'` in COLORS, then `material='paint.rust'`. Glows work the same way (`'glow_cyan.magenta'`). A place must also use the base `paint` somewhere, or the station check fails with "no semantic Material_Hull".
- **`band()` cuts the part's geometry.** Inset bands on heavily bevelled parts explode the triangle count (a rack went 35k → 16k by dropping the inset). `band()` slices the whole part; confine a band to a region by building a separate collar part.
- **`work_lamp()` glows on its back cap too.** Aimed-down lamps show only their backs to a top-down camera. Use a matte can, a visor and a lit halo ring the camera can see.
- **Tall vertical places read as slivers from the top.** Spread the plan unless the live sockets require height.

**Contracts and budgets**
- **Budgets (LOD0 triangles):** ships 10–45k, props ≈15k, stations 30–70k (trade hub up to 90k), landmarks 40–100k. LOD1 ≈ 40%, LOD2 ≈ 18%. Mark greebles with `s.detail = 1`.
- **Gameplay contracts:**
  - Places copy the live file's sockets automatically (`export_place`). Keep the structure inside the live bounding box so the sockets land on it.
  - Ships pin their sockets in source when the contract matters (see `kestrel.py`, `massline_express_liner.py`).
  - When master repairs a socket, carry it into the Forge source.
- **Brand-new place:**
  - Add a `fleet.json` entry with `new_place: true` and set `s.socket_names` and `s.socket(...)`.
  - Register it: parts-manifest row (copy a place row), `runtimeSlots.place`, `PLACE_FILES` in `src/render/partsLibrary.js`, and a pilot in `assets/ships/render-packages/pilots.json`.
  - **Release every new place before any full package rebuild.** A pilot without a release row breaks the rebuild for everyone. Run the blender `--live` exports, then `check-parts-manifest --sync`, then `build-sg04-release-assets --only ids`, then refresh the pilots, then rebuild all packages, then the census.
- **Draw size of a POI place:** `placeTargetRadius` sets the drawn radius and outranks the census ratio. `visualRadius` is the gameplay footprint; keep it at 20–60.

**Generated files and merges**
- **Every render package embeds the `pilots.json` hash.** Any pilot edit makes all packages stale, so rebuild all of them (`node scripts/build-render-package-pilots.mjs`). publish.mjs does this.
- **The census must equal a fresh run** (`node scripts/model-truth-census.mjs`). Commit the whole file and never splice rows. Splicing on HEAD lost 42 rows once.

**Render rigs and machine**
- **SwiftShader rigs:**
  - `fleet-look` needs `renderer.compile` before shooting and a camera re-pose per frame. It re-shoots blank frames.
  - `flight-look` must call `resumeAuthoredUpgradeQueueAfterOpening` or the ship stays a resolving marker.
- **Load:** renders are heavy. Run one at a time on the owner's laptop.
- **Blender cannot import meshopt release GLBs.** Import the source GLB under `assets/ships/parts/`.

**Model-derived interface data**
- `src/data/shipSilhouettes.js` and the poster images are generated from the models (see "After a player hull changes"). The poster *table* that lists them is `src/ui/hullPosters.js`.

## After a player hull changes

```
blender -b --python tools/blender/forge/silhouettes.py | grep SILHOUETTES_JSON   # paste into src/data/shipSilhouettes.js
node tools/art/render_hull_posters.mjs ship_<id>                                    # posters + manifest marks
node --test test/hull-integrity.test.mjs test/j07-hud-contract.test.mjs
```

## Several agents at once

Templates are in `tools/blender/forge/briefs/`. Each agent can write its own `ships/<id>.py` freely. `forge.py`, `forge_export.py` and `fleet.json` are
shared by every body, so after a kit edit consider the whole-fleet look (`GRAPHICS_PROGRAM.md` §2.4). `publish.mjs` rewrites shared generated files
(parts manifest rows, the release, `pilots.json`, render packages, the census), so two publishes at once clash: run them one after another.
