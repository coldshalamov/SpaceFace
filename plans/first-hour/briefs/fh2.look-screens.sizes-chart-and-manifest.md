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
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-chart-route-line
- **Wave:** 3
