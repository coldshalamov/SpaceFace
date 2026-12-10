# fh2-d-chart-port-markers-a: Rumours, lane chatter, convoy raids and race gates show on the new chart

- **Player gets:** The extra marks the game already earns (frontier rumours, lane chatter, convoy raids, race gates) still appear, now on the one chart.
- **Design call:** Each file is rewritten as a layer registered in the chart layer table (same inputs, new output form), then deleted as a separate module. Marks that have no player reading are dropped, not ported.
- **Build:**
  1. Convert the four files to layers in chartLayers.js (or a one-line registration each).
  2. Move callers; delete the four old files.
  3. Test: each layer shows when its condition holds in a live state.
- **Files:** src/ui/frontierRumorMapLayer.js, src/ui/laneChatterMapLayer.js, src/features/convoyRaid/mapMarkers.js, src/ui/racingMap.js, src/ui/chart/chartLayers.js, test/chart-port-markers-a.test.mjs. **Lane:** screens.
- **Deletes:** src/ui/frontierRumorMapLayer.js, src/ui/laneChatterMapLayer.js, src/features/convoyRaid/mapMarkers.js, src/ui/racingMap.js.
- **Done-when:** The four mark kinds draw on the chart in a normal save; the four old files are gone. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-port-markers-a.test.mjs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 80 minutes.
- **Depends on:** fh2-d-chart-layers
