# fh2-engine-render-ship-lod-family-tiers: hull families all have distance tiers in band

- **Player gets:** crowds of mixed hulls cost fewer triangles at distance with no visible pop.
- **Why:** ship-lod-all-hulls (d13a16c99a9) landed PARTIAL: the strict family-tier ratchet was not added because shipped packages fail the bands (atlas-production-v1 LOD1 is 38.5% vs 12-30%), several hulls miss siblings, and some faction kits have no distance family; the 100 px LOD1 example also conflicts with the 110 px LOD2 threshold.
- **Design call:** one consistent threshold table (LOD2 at a smaller projected size than LOD1). Add the census check that fails when a family lacks tiers or is out of band, with a ratchet list that can only shrink, and fix the cheapest offenders by regenerating tiers through the Forge decimation path (docs/visual-assets/README.md).
- **Files:** src/render/wholeShipLodPolicy.js, src/render/partsLibrary.js, scripts/check-asset-cost.mjs, test/whole-ship-lod-policy.test.mjs. **Budget:** 80 minutes. **Tier:** 2.
