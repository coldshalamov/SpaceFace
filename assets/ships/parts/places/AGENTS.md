# Places

A chart can show 50 markers at once. Each gets 512 triangles, separate from the
full flight model. A marker can use a decimated mesh, procedural art or the fallback
glyph. `check:atlas-integrity` covers the fallback.

[Registration](../../../../src/data/PLACE_REGISTRATION.md) covers `archetypeGlb` and
`landmarkGlb`. Oversized [hero landmarks](HERO_PLACES.md) declare `budgetClass: "landmark"`.
The tools are `scripts/author-place-archetype.mjs` and `scripts/promote-place-archetype.mjs`,
both taking `<place_id>`.
