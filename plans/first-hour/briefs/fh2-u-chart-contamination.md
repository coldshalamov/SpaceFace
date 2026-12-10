# fh2-u-chart-contamination: The chart shows how contaminated a sector is, once you have surveyed it

- **Player gets:** After you survey a sector, its tile on the chart wears a plain contamination read (clean, traces, heavy). A sector you have not surveyed shows nothing, so the chart rewards having gone there.
- **Design call:** Contamination already exists as a physical number and the save already keeps per-sector survey notes (mapKnowledge in the alien-ecology state), but no screen reads it. The chart reads the saved note only: never the live number, never for a sector you have not surveyed. Three bands, plain words (R18), drawn as a fill on the sector tile, not a ring (no-rings ruling).
- **Build:**
  1. In src/data/alienEcology.js add one pure reader contaminationBandFor(state, sectorId) returning null (never surveyed), "clean", "traces" or "heavy" from the saved note.
  2. In src/ui/galaxyMap.js tint the surveyed sector tile by that band and add one line in its hover card; unsurveyed sectors are untouched.
  3. Add test/u-chart-contamination.test.mjs: a state with a saved heavy note shows the heavy band; a state with no note shows none.
- **Files:** src/ui/galaxyMap.js, src/data/alienEcology.js, test/u-chart-contamination.test.mjs. **Lane:** screens.
- **Done means on:** Survey a sector in a normal save, open the chart: the tile reads its band; an unsurveyed sector reads nothing. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-chart-contamination.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
