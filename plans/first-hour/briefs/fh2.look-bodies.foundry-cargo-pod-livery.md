# fh2-look-bodies-foundry-cargo-pod-livery: Foundry cargo pods carry a hazard band, a lot stencil and a cage lamp even at 40 px

- **Player gets:** The freight riding the Foundry conveyors reads as industrial cargo: yellow-black band round the waist, a pale lot-number patch, a lit cage lamp on one end, instead of plain blue-grey boxes.
- **Feel / skill / environment:** Feel: working freight in a working hall. Skill: hazmat pods (red band) read as different mass from standard ones before you rope them. Environment: pods are thrown mass, so their identity must survive the LOD2 body drawn at 40 to 100 px.
- **Design call:**
  - Advisor call 2: "the authored cargo pod carries its stencil and hazard band at LOD2" and "fix what exists and never rebuild props". Same pod, same shape, same colliders (no collider change); new surface only.
  - Colours: standard band hazard yellow 0xb18a41 with black chevrons; hazmat band red 0xa83228 with black chevrons; lot patch stencil bone 0xe8e2cc; cage lamp amber, emissive HDR 2.0. Band: 18 percent of pod height, built as vertex-coloured Band_* quads so it survives decimation. Lot patch: a bone rectangle 20 percent by 12 percent on one side (LOD2 has no text; LOD0 and LOD1 get stencilled digits through tools/blender/forge/stencil.py). Cage lamp: recessed emissive nub on one end at all LODs. Corner bolts at LOD0 and LOD1 only.
  - LOD regeneration is explicit: after the base pod changes, regenerate pod LOD1 and LOD2 with scripts/engine/decimate-place-lods.mjs, which keeps nodes named Band_*, Patch_* and Lamp_*.
  - Wreck qualification: re-cooking a place GLB can trip wreck qualification and wreckHulkCollision.js; run the wreck-qualification test after the publish (git grep -l "wreckHulkCollision" test) and fix the manifest rows the cook moves, never the collider.
- **Build:**
1. Edit the pod recipe in tools/blender/forge/asset_bank_cargo.py to add Band_, Patch_, Lamp_ nodes for standard, standard_breached and hazmat, with the colours above.
2. Teach scripts/engine/decimate-place-lods.mjs to keep those node prefixes in LOD2; regenerate LOD1 and LOD2 for all three pods.
3. Publish through tools/blender/forge/publish.mjs; add test/foundry-cargo-pod-livery.test.mjs reading the three GLBs: each has the three node prefixes at LOD2 and a COLOR_0 attribute on the band; collider bounds are unchanged.
4. Run the wreck-qualification tests.
5. Open foundry-r1-t900 and foundry-r12-t300 stills at the 40 px LOD2 scale and find belt cargo; open the PNG and confirm the band, patch and lamp read.
- **Files:** tools/blender/forge/asset_bank_cargo.py, scripts/engine/decimate-place-lods.mjs, assets/ships/release/parts/places/place_cargo_pod_standard.glb, assets/ships/release/parts/places/place_cargo_pod_hazmat.glb, assets/ships/release/parts/places/place_cargo_pod_standard_breached.glb (and their _lod1 / _lod2 files), test/foundry-cargo-pod-livery.test.mjs. **Lane:** assets
- **Deletes:** The plain unmarked pod surface; no code path is left behind.
- **Done means on:** Always on: every pod in the Foundry, Adventure freight and encounters shows the livery.
- **Check:** node --test test/foundry-cargo-pod-livery.test.mjs plus the wreck-qualification tests; world-stills foundry-r1-t900 opened at LOD2 scale.
- **Budget:** 90 minutes. **Seat:** lane (assets lane; all 3D and asset work)
- **Depends on:** nothing
- **Wave:** 1
