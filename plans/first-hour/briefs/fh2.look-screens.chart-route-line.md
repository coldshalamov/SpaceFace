# fh2-look-screens-chart-route-line: The chart draws the route to your objective

- **Player gets:** On the chart a dashed line runs from your ship to your objective.
- **Feel / skill / environment:** Feel: the way is shown, not described. Skill: none. Environment: the chart is the plan.
- **Design call:** One polyline from the chart's own route data (the `chart-route` bench state proves one exists) drawn as an SVG path in the chart world layer. Dash styling is copied by class from the routeBeam effect in `src/ui/effects`, not imported (its coordinate space is different). No route, no line. Reduced motion: static dashes. 2 px, 6 on / 6 off, objective colour.
- **Build:**
1. In `chartWorld.js` add the route path layer reading the existing route points.
2. Style the dashes in `chartLayouts.js`.
3. Shoot `chart-route` and open it.
- **Files:** `src/ui/orrery/chartWorld.js`, `src/ui/orrery/chartLayouts.js`. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** The Chart whenever an objective is tracked.
- **Check:** `node scripts/ui-bench.mjs --shot=chart-route --walk`.
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-chart-opens-on-objective
- **Wave:** 2
