# fh2-d-chart-open-route: One chart key, one chart screen: every old map entry point opens the new chart

- **Player gets:** The map key, the pause menu, the station dock and mission entries all open the same chart; there is no galaxy-map-versus-sector-map choice.
- **Design call:** mapAuthority.js becomes the single place that says what the chart opens on (objective, ship, a named place). Every old entry (galaxy map key, sector map, dock, mission log, cargo deck, pause) calls it. No screen id for the old maps remains registered.
- **Build:**
  1. Route all entry points through mapAuthority.js.
  2. Unregister the old map screen ids in uiRoot.js and screenManager.js.
  3. Test: each entry opens the chart with the expected framing.
- **Files:** src/ui/mapAuthority.js, src/ui/uiRoot.js, src/ui/input.js, src/ui/screenManager.js, src/ui/navigation/cargoDeck.js, src/ui/screens/pause.js, test/chart-open-route.test.mjs. **Lane:** screens.
- **Deletes:** The old map screen registrations and their key bindings.
- **Done-when:** All entries land on the new chart on the default launch. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-open-route.test.mjs; npm run check:play-route.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 75 minutes.
- **Depends on:** fh2-d-chart-input, fh2-d-chart-objectives-routes, fh2-d-chart-minimap
