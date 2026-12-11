# fh2-d-chart-delete-galaxy-sector-maps-b: The old orrery chart chrome modules are gone

- **Slice 2 of 3.** Delete `src/ui/orrery/chartHub.js`, `chartInstruments.js`, `chartLabels.js` and `src/ui/map/mapWorkbenchCss.js` the same way as slice 1: move what a live screen still needs to its owner (the chart chrome CSS that the renderer brief said `chartLayouts.js` keeps stays there), delete the rest, fix importers, update `gameGraphModules.js`. Chart stills opened and clean at 1280x720 and phone (`--phone`, 844x390). Tier 3. Budget 90 minutes.
- **Files:** those four, src/ui/galaxyMap.js, src/ui/orrery/chartLayouts.js, src/ui/gameGraphModules.js, importers and their tests.
