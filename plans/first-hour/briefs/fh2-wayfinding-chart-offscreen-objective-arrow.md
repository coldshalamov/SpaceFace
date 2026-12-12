# Chart edge arrow points to objective beyond your view

`fh2-wayfinding-chart-offscreen-objective-arrow` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

When the objective lies outside the viewport, pin edge arrow pointing toward it, labelled with distance and travel estimate. Choice keeps the pilot in control rather than auto-panning. If no charted route exists, mark the arrow uncharted so the dashed fallback is not mistaken for a path.

**Files:** `src/ui/chart/chartObjective.js`, `src/ui/chart/chartView.js`, `src/ui/chart/chartMinimap.js`, `test/wayfinding-chart-offscreen-objective-arrow.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Open chart zoomed away from the objective and confirm an edge arrow names its direction, distance, and travel estimate.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
