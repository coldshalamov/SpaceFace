# Settled receipts stop burying your active work in the log

`fh2-wayfinding-log-receipts-collapse-after-three` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Group settled receipts under a dated, collapsed-by-default heading once more than three exist, keeping the newest receipt visible. Choice preserves the beam order while shortening the scroll to active work. Expanding restores the receipt rows unchanged, and a log with three or fewer receipts stays open as today.

**Files:** `src/ui/screens/missionLog.js`, `src/ui/logbookRecap.js`, `src/ui/orrery/logbookLayouts.js`, `test/wayfinding-log-receipts-collapse-after-three.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Complete four contracts, open the log, and confirm only the newest receipt shows until its heading is expanded.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
