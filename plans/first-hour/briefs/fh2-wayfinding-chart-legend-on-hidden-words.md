# Chart legend says on or hidden instead of colour alone

`fh2-wayfinding-chart-legend-on-hidden-words` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Give every chart legend entry a plain on or hidden word in addition to its colour swatch, reflecting the layer toggle state already shown in chartLayers. Choice avoids training pilots to decode colour alone. When on but contributing nothing at this zoom, say none visible here.

**Files:** `src/ui/chart/chartLegend.js`, `src/ui/chart/chartLayers.js`, `src/ui/chart/chartView.js`, `test/wayfinding-chart-legend-on-hidden-words.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Toggle contamination off in chart layers and confirm its legend row reads hidden while other rows still read on.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
