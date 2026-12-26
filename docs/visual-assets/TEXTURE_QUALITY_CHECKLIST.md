# Texture and graphics quality checklist

The standard every visual asset in SpaceFace is judged against. It exists so work is repeatable and
so "reviewed" means something specific. Written 2026-11-28 after auditing all 422 render packages and
recovering 53 generated textures that had never reached the repository.

Use with [`TEXTURE_GRAPHICS_HANDOFF.md`](./TEXTURE_GRAPHICS_HANDOFF.md) (current state of the pass)
and [`texture_library`](../../assets/incubator/texture_library/manifest.json) (the reusable source
texture set).

## How the texture system actually works

Understand this before touching a model, because it decides where a fix belongs.

- **Materials are assigned per package.** Most images are embedded. Some packages share KTX2
  files by content hash. When changing an authored map, trace which packages bind its output and
  rebuild the ones that need the correction.
- **Forged ships** (`tools/blender/forge/`) share five surface sets via `FINISHES` in `forge.py`:
  `panel` (hull, paint2, stripe, hazard, bare), `machinery` (gunmetal, dark, ceramic), plus
  factor-only glass, stone and glow. A change to `forge_textures.py` reaches **every forged ship** at
  once — the highest-leverage file in the fleet.
- **Place and kit models** (everyday space kit, wreck aftermath, stations) were built with per-asset
  image atlases and are textured one-off by `scripts/texture-*.mjs` helpers. There are ~28 of these,
  which is the accumulated debt this checklist is meant to stop growing.
- **Albedo is usually a near-white multiplier.** Colour comes from the material factor and the tile
  multiplies it. This is deliberate: it is why one tile can serve a dozen painted hulls. Do not bake
  colour into an albedo that is meant to be tinted.
- **Detail lives in the normal and ORM maps, not the albedo.** `generate_panel_set` keeps albedo
  near-uniform on purpose. A "flat-looking" surface is usually a relief or texel-density problem, not
  a missing albedo.

## The checklist

Judge each asset on all of these. A row is only "pass" when the asset was looked at in a real frame,
not just inspected as a file.

### 1. Every visible surface has a material story
- Each material is one of: textured, deliberately smooth, or emissive. There is no fourth category.
- A large, player-facing, painted or metallic surface with no map at all is a defect unless it is
  deliberate (glass, lens, decal face, tiny trim).
- Emissive materials legitimately carry no albedo or normal. Do not texture them to "fix" a count.
- Confirm the material role on the current model before accepting a borrowed texture. Check which
  visible faces use it, how its wear and relief match the substrate, and how those faces compare to
  adjacent assets. For a reused atlas, inspect the sampled island. A source copy or texture name
  alone cannot establish the binding.

### 2. Texture resolution matches what the camera can resolve
- Texel density must be defensible against the closest normal gameplay framing, not the authoring
  resolution. `PLACE_TEXTURE_BUDGET` in `scripts/build-place-release-assets.mjs` is the per-asset
  authority; anything not listed keeps authored size.
- A 1024 px set on a body that covers 20–60 px of glass is waste, not detail. Downsize it.
- Conversely, coarse albedo under fine relief maps reads as blurry: on the hull family the shared
  normal resolves 256 px/m while the per-ship albedo resolves 64 px/m.

### 3. Seams, tiling and UV placement survive
- Tiles must be seamless on all four edges, or the repeat must be hidden where the player cannot see
  it.
- Repeating patterns must not read as a checkerboard or obvious grid at chase distance.
- When replacing a map inside an atlas, **preserve every other island's position, size and
  channel packing**. A misplaced island silently changes a different part of the model.
- Check colour space: albedo is sRGB; normal, ORM, roughness and AO are linear.

### 4. Colour and value stay in contract
- Do not shift a tinted asset's hue or brightness when adding wear. The Anvil pod regression is the
  cautionary case: an image-operation ordering bug multiplied the albedo to ~50% brightness before
  anyone looked at it.
- Measure it. A mean-luminance readout over the asset's own pixels is cheap and catches this class of
  bug immediately.
- Wear on a clean factory-new asset is a style decision, not an automatic improvement. Match the
  asset's fiction (fresh vs derelict).

### 5. The relief and the lighting agree
- Normal maps are OpenGL convention (+Y up = green). Getting this wrong inverts every panel.
- `normalTexture.scale` is honoured by the runtime loader, so normal strength is a safe, cheap knob:
  it changes no texture, no bandwidth and no draw call.
- Do not fix a flat surface by changing global lighting or shader behaviour. That trades one asset
  for the whole game.

### 6. It holds up at every distance the player sees it
- Judge at chase (D≈144), close (D≈58) and inspect. Detail that only reads when enlarged is not
  detail.
- Watch for mip shimmer when raising normal strength or frequency: detail that crawls is worse than
  detail that is absent.
- Check every LOD, not just the finest.

### 7. Cost is stated, not implied
- Record texture count, dimensions, format, file bytes and draw count before and after.
- An added map is never free: it costs decode, upload, VRAM and bandwidth.
- A frame-time or FPS claim requires a matched gameplay measurement. A draw count is not a
  performance result.

### 8. It is wired, and it is current
- A built-but-unconnected texture is not done. Trace source → release GLB → render package →
  `src/render/assetIndex.json` (rebuilt by `scripts/build-asset-index.mjs`), and confirm the ordinary player route shows it.
- Rebuild through the owning scripts rather than editing release GLBs by hand, so a future rebuild
  reproduces the change.
- The strongest available proof is **byte identity**: rebuild and confirm the shipped package hash
  equals the package that was actually looked at.

## Reusing the texture library instead of generating again

`assets/incubator/texture_library/manifest.json` holds 54 purpose-written textures, each with
its original generation prompt, hash and intended material role.

The Forge fleet's live surface sets are separate and deliberately small, because they are shared by
every forged body: `forge_panel_*` (hull plating), `forge_machinery_*` (louvres and grating), and
`forge_stone_*` (rock). All three are generated deterministically by
`tools/blender/forge/forge_textures.py`; change them there, never by hand-editing the PNGs.

Before generating anything:
1. Search the library manifest by `family` and `purpose` for a texture that already fits.
2. Prefer a Forge finish or an existing tile and tune it (tint from the material factor, normal
   strength, roughness) over commissioning a new image.
3. If a new image is genuinely needed, add it to the library with its prompt so the next agent can
   find it.

Derive a sized, compressed release texture from the library source; never load the full-resolution
PNG into the game.

## Two gates, not one

Coverage has two failure modes and they need different checks. Run both after any asset change.

**Gate 1 — is a map bound?** `node scripts/measure-texture-coverage.mjs` classifies every material
slot in every shipped package as textured, bare-by-design (with the reason named in the code), or a
defect. The December 2 scan found 422 packages, 3,170 slots, 1,965 textured and 1,205 bare by
design. It found no missing-map defects under its role rules.

**Gate 2 — does the map carry information?** `node scripts/audit-degenerate-textures.mjs` reads
the dimensions of each shipped KTX2 image from its header and reports
bytes-per-1000-texels as an information-density proxy, plus which materials bind each image in which
slot. This catches known placeholder names and surfaces with unusually small payloads for their
dimensions. The December 2 scan found no known neutral placeholder binds. It flagged one
low-density texture, the Massline Core's deliberate sparse light mask.

For uncertain roles, `node scripts/graphics-coverage.mjs` classifies material slots by intended use.
On November 28 it flagged slit and lamp emitters, both narrative voids and the deck grate. Those
are deliberate finishes. Check the named surface and what it looks like at its actual size when
classification differs.

Below roughly 2 bytes per 1000 texels, inspect the sampled area and its channels. A genuinely flat
map can often become a scalar factor. A sparse light or markings mask can still carry the
information it needs.

## November 28 binding screen

`node scripts/measure-texture-coverage.mjs` screened 422 packages and 3,469 material slots on
2026-11-28. It classified 2,199 slots as textured and 1,270 as bare by design. It found zero
missing-map defects under its role rules.

The December 2 model review (git history: `design/program/fleet/graphics-asset-review/material-pass/DECEMBER_02_REVIEW.md`)
recorded what those surfaces looked like and where the bindings needed adjustment. Refresh the binding
screen against the current packages when a material changes.

| Area | State |
|---|---|
| Forged ships (shared `panel`/`machinery` sets) | Panel and machinery maps are bound. Palette, markings and profile still need review at play scale. |
| Everyday space kit (`esk_*`) | Structural materials use world-locked UVs and shared paint wear. Check the wraps and coated metal independently. |
| Rock and stone (`Material_Stone*`) | The shared stone set was applied to 24 throwables and 12 other forged stone users. Review the geology by substance. Ice now uses its fracture maps. |
| Wreck / Aftermath pieces | The binding screen passed. The family's build identity still has drift to reconcile. |
| Hand-built landmarks (`hyperion`, `haumea`, `hush`) | `FallenMast` gained UVs and a tile. The void surfaces keep their featureless appearance. |
| Emission, real glass, lamps, hazard markings, solar and grate | See the material role before judging map coverage. |

### Deliberately bare, and why

These surface roles can deliberately use a smooth finish.

- Real canopies use reflections and show the structure behind the glass. Check whether an ice shard,
  crystal or engine lens needs a view through it. Opaque surfaces can carry their own relief and
  highlight detail.
- **Emissive, glow and `__dead` roles:** emission is the whole surface. On derelicts, `__dead` glow and glass are extinguished panels — dark on purpose.
- **Lamp and signal lenses:** authored as flat colour so signal meaning stays unmistakable.
- **`esk_hazard_stripe`, `esk_hazard_volatile`:** warning markings must stay clean. Wear on a caution stripe reads as a defect, not detail.
- **`esk_solar_cell`:** photovoltaic faces have their own authored look.
- **`esk_deck_grate`:** the grate pattern is the detail.
- **`HushVoidDisc`, `FractureMouth`:** narrative voids, meant to be featureless.

## Recording a review

An event in `design/program/fleet/graphics-asset-review/material-pass/events/` is the record. Include
the package hash, what you actually looked at, what changed, the evidence paths, the measured cost,
and what is still unverified. Refresh the inventory
(`node scripts/fleet/refresh-material-inventory.mjs`) after asset changes.

An event saying "reviewed" with no frame, or a frame with no hash, is not a record.
