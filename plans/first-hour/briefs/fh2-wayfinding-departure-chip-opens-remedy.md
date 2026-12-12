# Departure check chips open the screen that fixes them

`fh2-wayfinding-departure-chip-opens-remedy` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Turn each not-ready Departure Check chip into the verb for its existing remedy screen, such as sell cargo in Market or repair in Shipworks, instead of leaving it as inert text. Choice makes undock refusal actionable in one tap. Legal checks stay explanatory, with no destination.

**Files:** `src/ui/station/stationDepartureModel.js`, `src/ui/station/stationApp.js`, `src/ui/views/stationFrames.js`, `test/wayfinding-departure-chip-opens-remedy.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Dock with unsold cargo, open Departure Check, tap its chip, and confirm Market opens with that cargo row selected.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
