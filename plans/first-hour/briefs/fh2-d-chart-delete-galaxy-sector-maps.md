# fh2-d-chart-delete-galaxy-sector-maps: The old galaxy map and sector map are deleted

- **Player gets:** Nothing visible changes: the map you use is the new chart, and the two old map systems are gone from the game.
- **Design call:** galaxyMap.js (about 13,700 lines), the holo field, harbor plan, nav context, parity bridge and workbench css are deleted with every import. Any remaining reader of their data moves to the chart model. Any piece with a live caller that is not a map moves to its true owner first (named in the commit). A source-reading test pins that no src file imports the deleted modules.
- **Build:**
  1. Move remaining callers (hud.js, base.js, codex.js, missionLog.js, bar.js, contracts.js, market.js, industry.js, automationPanel.js, footprint.js and the others found by git grep) onto mapAuthority.js or the chart model.
  2. Delete the files; update gameGraphModules.js.
  3. Add test/chart-no-old-maps.test.mjs.
- **Files:** src/ui/galaxyMap.js, src/ui/map/holoField.js, src/ui/map/harborPlan.js, src/ui/map/mapNavContext.js, src/ui/map/mapParityBridge.js, src/ui/map/mapWorkbenchCss.js, src/ui/orrery/chartHub.js, src/ui/orrery/chartInstruments.js, src/ui/orrery/chartLabels.js, src/ui/gameGraphModules.js, test/chart-no-old-maps.test.mjs. **Lane:** screens.
- **Deletes:** The files listed.
- **Done-when:** The game boots and the chart opens with the old map files absent; the new test is green. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-no-old-maps.test.mjs; npm run -s check:sim; npm run check:play-route.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-chart-open-route, fh2-d-chart-port-markers-a, fh2-d-chart-port-markers-b
