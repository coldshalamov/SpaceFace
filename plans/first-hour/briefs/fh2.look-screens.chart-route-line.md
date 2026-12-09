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
- **Lead correction (12-09, verified at HEAD — overrides owner/files above):**
  1. **Files reassigned:** `src/ui/galaxyMap.js` is the draw owner (canvas; plotted-route Hand beam ~:10280-10310, galaxy goal ring/label ~:10723-10746). `chartWorld.js` is a canvas ground painter with no route points — drop it. `chartLayouts.js` is CSS-only — drop it; dashes are canvas `setLineDash([6,6])` at 2px (routeBeam copy spec `src/ui/effects/routeBeam.js:23-27`, reduced-motion kill :33), objective colour. Add a pure helper + test under `src/ui/map/` ONLY if you extract one (name it in your report).
  2. **Scope defined:** galaxy view, tracked goal (`activeMapGoal` galaxyMap:575 / mission preview legs), gated like the goal (`_layers.route||mission`), SUPPRESSED when a plotted `nav.route` already reaches the goal (`routeHeadsHere` ~:10961 — no double line), no objective → no line. In-sector ship→waypoint beams already exist (system :11373, local :12134ff) — do not duplicate them; your gap is off-sector/no-plotted-route to tracked goal. Straight ship→goal polyline is acceptable; sector-leg polyline via `_previewRouteTo` (:4687, display-only `_navContext` :4659) also acceptable — pick one, never assign `nav.route`, say which in report.
  3. **Proof:** unit test through live producer (tracked off-sector objective + no nav.route → polyline points; no objective → none; plotted-to-goal → suppressed) + ui-bench `chart-route --walk` AND a state/shot where objective ≠ plotted sector_io_reach (bench route alone won't prove it); open PNGs.
  4. chartLayouts dirty hunk is unrelated ensureStyle dedupe — untouched (file dropped). galaxyMap dirty entityIndex hunks outside draw sites — own-commit begin, commit only yours.
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-chart-opens-on-objective
- **Wave:** 2
