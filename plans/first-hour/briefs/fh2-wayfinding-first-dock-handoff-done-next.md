# First dock handoff steps say Done or Next in words

`fh2-wayfinding-first-dock-handoff-done-next` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Prefix each departure handoff step with Done or Next in words, and make the Next step open its existing destination screen. Choice makes first-dock progress legible without colour. If a step record is unavailable, hide that step rather than showing it as undone.

**Files:** `src/ui/station/stationDepartureModel.js`, `src/ui/station/stationApp.js`, `src/presentation/stationBerthStage.js`, `test/wayfinding-first-dock-handoff-done-next.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

On a first dock follow Next from handoff, complete it, return, and confirm that step now reads Done.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
