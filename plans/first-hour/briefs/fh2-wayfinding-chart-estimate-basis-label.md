# Chart travel estimate says whether route is plotted or guessed

`fh2-wayfinding-chart-estimate-basis-label` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Label the objective travel estimate with its basis, either via plotted route or straight line, uncharted. Choice stops pilots trusting the dashed fallback as a flown path. If the basis changes while the chart is open, relabel the estimate in place.

**Files:** `src/ui/chart/chartObjective.js`, `src/ui/chart/chartView.js`, `src/ui/navigationWaypoint.js`, `test/wayfinding-chart-estimate-basis-label.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Plot no route to a distant objective, open chart, and confirm its estimate is labelled straight line, uncharted.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
