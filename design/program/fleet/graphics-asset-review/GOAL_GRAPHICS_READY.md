All 422 render packages. Check every item, fix what fails. Scoreboard: `node scripts/audit-visual-verification.mjs` -> 422/422.

### Textures
1. No texture on a large surface is a bug. Only glass, lens, emissive, voids exempt; write why.
2. No normal map on a large flat surface reads as plastic. Add relief.
3. Placeholder maps (4x4, "neutral_", under 2B/1000 texels) are constants. Delete or replace.
4. Tinted albedo must be near-white. Baked colour multiplies dark.
5. Resolution above what the camera resolves is waste: 1024px on a 40px prop becomes 256.
6. Under ~128px on a close-up hero looks blurry.
7. Roughness/metallic that barely vary are scalar factors, not an ORM map. Delete it.
8. Texel density matches across one object. No part crisper or blurrier than its neighbour.
9. Albedo is sRGB; normal and ORM linear. Wrong space washes or crushes the surface.
10. Normal green is OpenGL (+Y up) or panels light backwards.
11. Tiles seamless on all edges. No visible grid.
12. A huge stretched tile repeats visibly. Vary UV scale or rotation.
13. Emissive needs no albedo or normal; adding them costs and changes nothing.

### Performance, never by making it worse
14. One mesh per material costs a draw call. Merge.
15. Over ~6 materials on one prop: consolidate.
16. A full 6-map set on a 40px object is waste. Cut it.
17. Each LOD must cut triangles; the switch must not pop.
18. LOD0 triangles the player never resolves are waste.
19. Tiny props casting shadows nobody sees: disable casting.
20. Stacked transparent layers cost overdraw. Cut layers.
21. Similar assets share textures instead of 40 unique 1024s.
22. Every GLB gets meshopt compression.
23. Unused UV sets and vertex attributes removed.
### Looks
24. At chase distance the silhouette reads as an object, not a blob.
25. Detail finer than the player resolves is cost, not quality.
26. The object separates from black space. Black on black vanishes.
27. Curved surfaces show no faceting.
28. No stretched UVs. Check the worst face on each object.
29. Wear belongs on edges and corners. Even smear reads as dirt.
30. Streaks follow gravity or travel direction, never random noise.
31. Glow brightness consistent across siblings; lit windows share one colour temperature.
32. Within a family, panel scale and wear match. Compare to the best member; name the cheaper part.
33. No z-fighting, holes or gaps.
34. Collision matches what the player sees.
35. Small props carry less detail than hero assets.
### Loop
Batch-capture (`node .devshots/zcode-esk/capture-batch.mjs --limit=8`), open every frame, answer all 35 naming the part, fix at source, rebuild, re-capture, record. Then measure frame time and FPS on a real gameplay frame; make `npm run gate` pass.

Do not end the turn until the scoreboard reads 422/422 and perf numbers exist. A script passing, a count hitting zero, a batch finishing, a locked lane, a memory failure, or wanting to report are not stop conditions. Blocked: retry, note it, move on, come back.
