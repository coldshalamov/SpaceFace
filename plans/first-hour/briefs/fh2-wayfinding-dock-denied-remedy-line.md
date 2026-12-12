# Denied docking banner says what must change to berth

`fh2-wayfinding-dock-denied-remedy-line` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Append one remedy line to the dock-denied banner naming, in the denial's terms, what condition must change before docking can succeed. Choice keeps the refusal readable as guidance rather than a refusal. If no remedy field exists, omit the line rather than inventing station advice.

**Files:** `src/ui/dockDenyBanner.js`, `src/ui/dockArrival.js`, `src/ui/orrery/visorDockCue.js`, `test/wayfinding-dock-denied-remedy-line.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Attempt docking at a denied station and confirm banner states the blocking condition plus what must change first.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
