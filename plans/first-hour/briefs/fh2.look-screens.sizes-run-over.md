# fh2-look-screens-sizes-run-over: Run Over is clean at every show size

- **Player gets:** Run Over fits with no clipped word, with the best-moment line, the build panel and the stencil headline all visible.
- **Feel / skill / environment:** Feel: the end of a run reads cleanly. Skill: the build is readable. Environment: none.
- **Design call:** Owns `crucibleResultsLayouts.js` after the best-moment, build-and-again and stencil jobs. Phone: stack as headline, quote, best moment, build, actions; actions at least 44 px high. Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. 
- **Build:**
1. Shoot `crucible-results,crucible-results-early,crucible-results-win` at the four sizes and `--phone`.
2. Fix the capped findings; `--walk`.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/ui/orrery/crucibleResultsLayouts.js`, `src/ui/screens/crucible.js`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Every death and win.
- **Check:** The shoot command above, first eight findings cleared.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-run-over-best-moment, fh2-look-screens-stencil-run-over-station-names, fh2-content-first-hour-run-over-build-and-again
- **Wave:** 4
