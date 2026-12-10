# fh2-d-chart-objectives-routes: The chart opens on your objective and draws the route to it, and shows contamination and faction fronts

- **Player gets:** Press the chart key and it frames you and your objective; a dashed route runs from the ship to the goal and is the same line you follow in flight.
- **Design call:** The objective, the route polyline and the travel estimate come from the one route source the autopilot already uses (routePreview.js), drawn as a chart layer. The chart opens fitted to ship plus objective; with no objective it opens on the ship at local zoom. The contamination read and faction-front nudges that the old chart add-on jobs wanted become two more layers on the same table. 2 px dash, objective colour, static under reduced motion. chartObjectiveLine.js, mapRouteRibbon.js and routePreview.js are folded in: one route, one drawing.
- **Build:**
  1. chartObjective.js: open-fit, route layer, objective marker, contamination and front layers.
  2. Fold the three map route files into it and move callers.
  3. Test: with a tracked mission the chart opens fitted to both points and a route polyline exists.
- **Files:** src/ui/chart/chartObjective.js, src/ui/map/chartObjectiveLine.js, src/ui/map/mapRouteRibbon.js, src/ui/map/routePreview.js, src/ui/kit/objectiveLines.js, test/chart-objective.test.mjs. **Lane:** screens.
- **Deletes:** src/ui/map/chartObjectiveLine.js and src/ui/map/mapRouteRibbon.js.
- **Done-when:** A tracked objective shows on the chart with its route in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-objective.test.mjs; node scripts/ui-bench.mjs --shot=chart-route --walk.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-chart-layers
