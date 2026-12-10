# fh2-d-chart-renderer: The chart zooms continuously from the whole system down to the rocks beside the ship

- **Player gets:** Open the chart and the terrain is drawn like the place it is; scroll or pinch from the whole system to the rocks around you with no switch of map mode.
- **Design call:** One canvas, one camera with a smooth log-scale zoom and pan (eased, one clock), features drawn per level of detail from the model with cross-fade between bands, so nothing pops. Terrain is drawn as terrain (sector basins, rock-field density as scattered rock shapes, hazard zones as lit boundaries), not as icons on black. Style is neon clockwork: machined dark plate, ticked range rings and bearing marks that turn with zoom, neon only on what matters. Tile layers bake once per band into offscreen canvases and are reused; the per-frame cost is blits plus live marks. The chart replaces the old chart world in src/ui/orrery/chartWorld.js and chartLayouts.js.
- **Build:**
  1. chartCamera.js: log zoom, pan, fit-to-feature, eased; reduced motion is a cut.
  2. chartView.js: tile bake per LOD band, cross-fade, ticked rings in chartStyle.js.
  3. Point the chart screen at the new view; add catalog ids chart-system, chart-sector, chart-local to scripts/lib/uiBenchCatalog.mjs; shoot all three, open the PNGs, fix what you see.
- **Files:** src/ui/chart/chartView.js, src/ui/chart/chartCamera.js, src/ui/chart/chartStyle.js, src/ui/orrery/chartWorld.js, src/ui/orrery/chartLayouts.js, scripts/lib/uiBenchCatalog.mjs. **Lane:** screens.
- **Deletes:** The old chart world drawing in src/ui/orrery/chartWorld.js and its layout rules.
- **Done-when:** The Chart screen shows one continuous zoom in a normal save; the three stills read as the same place at three scales. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node scripts/ui-bench.mjs --shot=chart-system, --shot=chart-sector, --shot=chart-local, then --walk; open the PNGs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-chart-data
