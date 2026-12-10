# fh2-look-screens-sizes-chart-and-manifest: The chart and manifest are clean at every show size

- **Player gets:** The chart and the manifest show every label without clipping.
- **Feel / skill / environment:** Feel: legible maps. Skill: none. Environment: none.
- **Design call:** Same family rule. The local and galaxy views are not shot here (the Chart is the one map). Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. 
- **Build:**
1. Shoot `chart,chart-route,manifest,manifest-hand` at the four sizes.
2. Fix the capped findings in `chartLayouts.js`, `chartLabels.js`, `manifestLayouts.js`.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/ui/orrery/chartLayouts.js`, `src/ui/orrery/chartLabels.js`, `src/ui/orrery/manifestLayouts.js`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Chart and manifest.
- **Check:** The shoot command above, first eight findings cleared.
- **Lead correction (12-09, verified at HEAD — sibling sizes pattern):** Exact shoots: `node scripts/ui-bench.mjs --shot=chart,chart-route,manifest,manifest-hand --viewports=1920x1080,1536x864,1280x720 --walk` and same shots `--viewports=844x390 --phone --walk` (landscape phone cell; plain --phone is wrong portrait). Number/sort findings yourself (bench unsorted), fix first ≤8 by severity (overlap > clipped > offscreen), list rest; record counts before, rerun IDENTICAL commands after and verify numbers MOVE (inert-CSS lesson from sibling jobs: dump rects/specificity when a fix doesn't move numbers; artefact findings get evidence + drop inert rules). Dirty ensureStyle hunks in chartLayouts/manifestLayouts + deckplate sidecar are other agents' — own-commit begin first, commit only yours + attributable sidecars.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-chart-route-line
- **Wave:** 3
