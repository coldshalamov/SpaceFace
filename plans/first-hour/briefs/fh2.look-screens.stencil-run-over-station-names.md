# fh2-look-screens-stencil-run-over-station-names: The Run Over headline and station names wear the stencil

- **Player gets:** The Run Over headline and each station's name plate are stencil lettering; body text is unchanged.
- **Feel / skill / environment:** Feel: your end and your port have names painted on them. Skill: none. Environment: a station's plate matches its owner.
- **Design call:** UI ruling 6 (option B): face on headings only; never on buttons, numbers or running text. Civil stations set the name in the livery colour at full opacity; yard and outlaw stations add a 1 px dark inset (no wear token needed). Targets: the Run Over headline in `src/ui/orrery/crucibleResultsLayouts.js` (the real file; `crucible.js` line 4666 points there) and the station name in the dock header that `stationApp.js` renders (`.sx-dh__name`; confirm with one grep), styled by `stationStandard.js`. Depends only on the face; lands right after it.
- **Build:**
1. Set the heading class in `crucibleResultsLayouts.js` and the station-name selector in `stationStandard.js` to `--dp-face-stencil`; add the owner hook only if the strips job already set `data-station-owner`, otherwise the livery colour is the default.
2. Verify the longest station name fits at 1280x720.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
4. Shoot `crucible-results,station-hub,station-market`.
- **Files:** `src/ui/orrery/crucibleResultsLayouts.js`, `src/ui/orrery/stationStandard.js`, `src/ui/station/stationApp.js`. **Lane:** screens
- **Deletes:** The old heading face rules on the two headings.
- **Done means on:** Every death and every dock.
- **Check:** `node scripts/ui-bench.mjs --shot=crucible-results,station-hub,station-market --walk`.
- **Budget:** 20 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-stencil-face-build
- **Wave:** 2
