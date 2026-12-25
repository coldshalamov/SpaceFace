# assets/ships/parts/places/

Models of the places a player flies up to: stations, gates, buoys, hulks, rocks. Export and promotion are in `assets/ships/AGENTS.md`;
registering a place is in `src/data/PLACE_REGISTRATION.md`; hero candidates are in [`HERO_PLACES.md`](./HERO_PLACES.md).

- **The chart marker is a different object from the model.** The model fills the screen at 200 WU (up to 65 MB / 1.1 M triangles for a hero
  landmark). A marker is at most 512 triangles, with 50 or more on screen. Loading a gameplay GLB to draw a marker is the mistake to avoid.
- Markers come in three kinds, cheapest first: `glb-derived` (decimated from the model), `procedural`, `glyph` (cannot fail). Because of the
  glyph, **a new place never needs art to ship**; `check:atlas-integrity` asserts it.
- Ordinary hulks, debris and beacons can share silhouettes.
- Author with `node scripts/author-place-archetype.mjs <place_id> [--blender=path/to/blender.exe]`, then
  `node scripts/promote-place-archetype.mjs <place_id>`. Register as `archetypeGlb` or `landmarkGlb` in
  `assets/ships/parts/parts_manifest.json`; a hero over the part profile declares `budgetClass: "landmark"`.
- Checks: `check:atlas-integrity`, `node scripts/check-parts-manifest.mjs`, `check:asset-reachability`.
