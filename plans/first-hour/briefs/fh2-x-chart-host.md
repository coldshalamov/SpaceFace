# The full-screen chart is the new chart, with every map action moved over

**Player gets.** Opening the map shows the one continuous chart (owner ruling), with plot, route, claims, trade and fog intact; the old galaxy map is deleted.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

`ui/chart/chartScreen.js` is **absent** at HEAD. `ui/uiRoot.js:179` lazy-loads `galaxyMapScreen` from `ui/galaxyMap.js:4431`. Port the actual host using the existing chart model, camera, input and layers (`ui/chart/chartWorldModel.js:47`, `chartView.js:77`, `chartLayers.js:1664`, `chartInput.js:570–578`). Keep the screen key, open/focus handoff, plot/engage, claims, route, trade and fog behavior (773–1052, 3075–3358, 3604–3714, 4213–4226). Move `ui/screens/footprint.js:25` and the dynamic map bridge in `ui/radar.js:3256,3347`. Wire the lazy route and update generated graph membership before deleting the old map and its four chrome imports (22–36). Avoid a second live screen.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-chart-host; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Opus

**Files:** src/ui/chart/chartScreen.js, src/ui/uiRoot.js, src/ui/galaxyMap.js, src/ui/screens/footprint.js (plus the live callers the design call names; list every file you touch in your report)
