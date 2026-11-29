# Graphics and texture work: continuation guide

Updated 2026-11-28, second continuation. The goal is a consistent, higher-quality look across the
whole game — especially where smooth or generic surfaces sit beside detailed parts of the same
object — while keeping gameplay readable and performance intact. The work is **not complete**.

Read [`TEXTURE_QUALITY_CHECKLIST.md`](./TEXTURE_QUALITY_CHECKLIST.md) for the standard every asset is
judged against, and [`texture_library/manifest.json`](../../assets/incubator/texture_library/manifest.json)
for the reusable source textures.

## What changed in this continuation

The previous session generated 53 purpose-written textures and lost most of them: only 8 ever reached
the repository. All 53 are now recovered, catalogued and reusable.

- **Texture library recovered.** `assets/incubator/texture_library/` holds 53 generated textures in
  16 families, each with its original generation prompt, hash and purpose. 8 are already in use
  elsewhere; **45 are available source candidates that nothing has used yet.** Rebuild the catalog
  with `node scripts/recover-texture-library.mjs` (dry-run supported) and annotate live usage with
  `node scripts/annotate-texture-library.mjs`.
- **Everyday space kit treated as a family.** This was the biggest texture gap in the game: 29 bodies
  had no UVs on most of their primitives, so their surfaces could never carry a texture. All 46
  source bodies now get world-locked triplanar UVs plus one shared paint-wear albedo on structural,
  painted, metal, armour and tank roles, with hazard stripes, glass, solar, ore, radiators and every
  light deliberately left clean. Flat `esk_` material slots fell from 101 to 18. See
  `events/everyday-space-kit-wear-pass.json`.
- **Anvil condensate pod shipped.** The corrected wear candidate that had been blocked on host memory
  was finally rendered, approved and integrated; the shipped package is byte-identical to the frame
  that was approved. See `events/anvil-condensate-pod.json`.
- **Disk reclaimed.** `.devshots/` had grown to 182 GB across 1.3M files. 46 GB of abandoned,
  unreferenced scratch (>3 days old) were deleted with `scripts/reclaim-devshots.mjs`, which protects
  the game lock and anything a review record cites. Nothing referenced by a record was removed.

## Start from the current state

- `design/program/fleet/graphics-asset-review/material-pass/README.md` explains the live review
  inventory. Refresh with `node scripts/fleet/refresh-material-inventory.mjs` (~80 s).
- 422 render packages. **30 currently show `stale`**: that is the everyday-kit family, whose old
  per-asset events were written before this pass. The family event above supersedes them; refresh
  each one to a current event as it is re-reviewed so the ledger stops reporting stale.
- Only one game instance at a time: prefix any capture with `node scripts/fleet/game-lock.mjs run --`.
  The lock aborts when Windows commit headroom falls under 4,096 MiB. Concurrent agent sessions with
  headless browsers routinely caused that during this pass, so budget retries or wait for a quiet
  machine. My captures committed ~3.4 GB of the 8 GB allowed, so the failure is host-wide pressure,
  not this work.

## Where the coverage gaps are

Measured across 422 packages and 312 distinct material names.

| Area | State |
|---|---|
| Forged ships (shared `panel`/`machinery` sets) | Good: ~1,600 fully-textured slots; the fleet reads consistently. |
| Everyday space kit (`esk_*`) | **Treated this pass.** Flat slots 101 → 18. Remaining flat slots are glass, lights, solar, ore and grate by design. |
| Rock and stone (`Material_Stone*`) | Still thin: several asteroid bodies carry 4 flat stone slots with no relief. The library has `rock_igneous_granular`, `rock_silicate_low_contrast`, `rock_fractured_slate`. |
| Foundry decks and floors | Procedural/system-level; library has nine `deck` tiles untried. See `systems/foundry-deck.json`. |
| Wreck / Aftermath pieces | Partially treated and **currently blocked**: 8 wreck-pack sources drifted from their recorded identity, so a full pack build fails. See below. |
| Station atlases | Library has three atlas-edit candidates (`atlas_edit_*`) made for specific atlas layouts. |
| Emissive materials | ~1,143 slots with no maps — correct by design. |

The highest-value next jobs, in order:

1. **Look at the everyday-kit result in a frame.** It is integrated and structurally verified but no
   after-frame exists yet. Run the capture, compare against
   `.devshots/zcode-esk/frames/`, and only then decide whether 3 m per tile is the right scale or
   whether any role reads too dark.
2. **Rock and stone relief.** ~4 flat slots per asteroid body, and the library already holds suitable
   rock albedo.
3. **Wreck pack drift.** Decide what the 8 modified wreck sources should be, re-record with the same
   deliberate pattern, and rebuild that family.
4. **Foundry decks.** Nine deck tiles unused; the current deck work is one texture on an instanced
   plane.

## Reusing the library instead of generating again

Before commissioning a new image, search `texture_library/manifest.json` by `family` and `purpose`.
The biggest untried groups:

- **deck** (9): `foundry_deck_charcoal_dark`, `foundry_deck_light_worn`,
  `foundry_deck_charcoal_oxidised`, `foundry_deck_scuffed_grey`, `foundry_deck_brushed_weld`,
  `foundry_deck_pale_230`, `foundry_deck_plate_pale_worn`, `maintenance_walkway_grating`,
  `hangar_floor_plate_grey`
- **paint** (8): `painted_ochre_industrial_worn`, `painted_navy_alloy_worn`,
  `paint_multiplier_near_white_chips`, `authority_panels_multiplier`, `painted_charcoal_mining_machine`,
  `painted_dark_brown_rubbed`, `paint_multiplier_light_grey_subtle`, `paint_overlay_patches_chipped`
- **hull** (5): `hull_sheet_edit_panel_preserved_a/b`, `hull_sheet_edit_panel_interiors`,
  `hull_panel_multiplier_neutral`, `hull_multiplier_near_white_235`
- **rock** (3), **wreck** (2), **engine** (3), **container** (2), **tech** (3), **metal** (2),
  **atlas** (3), plus `armor_ceramic_offwhite`, `weapon_housing_ceramic_grey`,
  `scrap_metal_multiplier_orange`, `rescue_capsule_hatch`, `ringworld_inhabited_surface`,
  `fungal_membrane_pale`

These are full-resolution sources. Derive a sized, compressed release texture from them; never load
the PNG into the game directly.

## Workflow for each improvement

1. Read the current event, source and release/package identity. Look at the asset from the framings
   the player actually sees, and identify the exact material and UVs covering the weak area. A
   solid-colour surface, an intentionally smooth part and a missing texture are three different
   problems; the first thing to check is whether the primitives even have UVs.
2. Prefer reusing a library tile or improving an existing map in its current slot. Preserve sRGB for
   base colour and linear for normal/ORM. Keep albedo as a near-white multiplier when the material
   factor supplies the colour.
3. Stage and compare real before/after frames with consistent camera and lighting. Reject changes
   that spoil authored detail, read too dark, repeat visibly, or only look better enlarged.
4. Wire the source/build path so a rebuild keeps the change, and prefer a **byte-identity** check:
   rebuild and confirm the shipped package hash equals the package you actually looked at.
5. Record the event with exact hashes, what you viewed, the measured cost and the outstanding work.
   Refresh the inventory afterwards.

## Family build lanes (learned the hard way)

- Everyday-kit and wreck-pack bodies ship through `scripts/build-pack-release-assets.mjs --only=…`,
  **not** the place lane. `build-place-release-assets.mjs` rejects them as unknown ids.
- The pack builder verifies each source against its recorded sha256/bytes in the family
  `evidence/build-report.json`. An intentional source change must be re-recorded deliberately —
  `node scripts/record-everyday-kit-sources.mjs` does this for the kit — or the build refuses.
- After changing a release GLB, clear that pilot's `sharedKtx2Hashes` in
  `assets/ships/render-packages/pilots.json` before rebuilding the render package, otherwise the
  compiler rejects the stale declared hash.
- World-locked UVs exceed 0–1 and glTF quantization will skip `TEXCOORD_0`. That is expected and
  correct for tiling surfaces.
