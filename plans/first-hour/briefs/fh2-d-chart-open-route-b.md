# fh2-d-chart-open-route-b: Dossier and entity links open the chart through the one map authority

- **Player gets:** Tapping a place link in a dossier or entity card opens the same chart framed on that place, the way the M key and every station entry do.
- **Why:** `fh2-d-chart-open-route` (b12e2a45e47) routed M and N through mapAuthority but left `src/ui/entityLinks.js:255` pushing the chart screen directly, with no framing; its `ui:entityRoute` event has no consumer for the chart.
- **Build:** In entityLinks.js, replace the direct push with the mapAuthority open call carrying the entity's place as the named-place intent; remove the dead `ui:entityRoute` chart branch if nothing consumes it. Extend `test/chart-open-route.test.mjs` with one case that follows a real entity link through to the chart's framing.
- **Files:** src/ui/entityLinks.js, test/chart-open-route.test.mjs, src/ui/mapAuthority.js (only if the named-place intent needs a field). **Lane:** screens.
- **Done-when:** git grep shows no screen push of the chart outside mapAuthority.js. Risk tier 2. Budget 40 minutes.
