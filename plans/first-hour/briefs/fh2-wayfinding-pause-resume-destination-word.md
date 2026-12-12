# Pause resume verb names whether you return to flight or station

`fh2-wayfinding-pause-resume-destination-word` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Label the pause resume verb by destination, Resume flight when airborne and Return to station when docked, using docked state. Keep it the default focused verb for keyboard and pad. If departure or loading is in progress, disable it naming the pending action.

**Files:** `src/ui/screens/pause.js`, `src/ui/flightHelm.js`, `src/ui/uiRoot.js`, `test/wayfinding-pause-resume-destination-word.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Pause while airborne then dock and pause again, confirming resume verb changes destination wording each time.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
