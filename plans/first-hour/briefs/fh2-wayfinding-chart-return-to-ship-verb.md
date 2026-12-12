# Chart keeps a Return to ship verb after you pan away

`fh2-wayfinding-chart-return-to-ship-verb` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Keep a Return to ship verb visible after any pan away from the player marker, beside the centre-key hint pilots already use. It recentres on the player position without resetting zoom or layers. If the marker is already centred, hide the verb.

**Files:** `src/ui/chart/chartCamera.js`, `src/ui/chart/chartInput.js`, `src/ui/chart/chartView.js`, `test/wayfinding-chart-return-to-ship-verb.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Pan the chart away from your ship, tap Return to ship, and confirm the view recentres at the same zoom level.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
