# fh2-d-chart-port-markers-b: Caches, wrecks, trade reads, career readouts and relief show on the new chart

- **Player gets:** Hidden caches, unique wrecks, trade margins and career readouts remain on the chart, drawn with the terrain instead of floating over it.
- **Design call:** Same rule as the first port job: each becomes a registered layer. atlasRelief.js (terrain shading) is superseded by the terrain layer from the data job and is deleted, not ported. Trade and career reads become zoom-gated overlays that appear at system band only.
- **Build:**
  1. Convert the five files to layers; delete atlasRelief.js.
  2. Move callers; delete the old files.
  3. Test: each shows in the band it is meant for.
- **Files:** src/ui/pallasHiddenCacheMapLayer.js, src/ui/uniqueWreckMapLayer.js, src/ui/vestaOreCacheMapLayer.js, src/ui/map/chartTradeRead.js, src/ui/map/careersReadout.js, src/ui/map/atlasRelief.js, src/ui/chart/chartLayers.js, test/chart-port-markers-b.test.mjs. **Lane:** screens.
- **Deletes:** The six files listed, each deleted as its callers move.
- **Done-when:** The marks draw on the chart in a normal save; the six old files are gone. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-port-markers-b.test.mjs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 80 minutes.
- **Depends on:** fh2-d-chart-layers
