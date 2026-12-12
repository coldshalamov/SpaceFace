# Lost target panel briefly keeps its name and retarget hint

`fh2-wayfinding-target-lost-panel-holds-briefly` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

When the selected target is lost, keep its panel briefly showing the last name with Lost and the existing retarget key word. Choice prevents a mysteriously blank panel mid-fight. Selecting a new target replaces the lost reading immediately, and expiry clears it without leaving a permanent ghost entry.

**Files:** `src/ui/targetPanel.js`, `src/ui/views/targetFrame.js`, `src/ui/hudAttention.js`, `test/wayfinding-target-lost-panel-holds-briefly.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Lock a target, destroy it in flight, and confirm its panel briefly reads name Lost before clearing cleanly.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
