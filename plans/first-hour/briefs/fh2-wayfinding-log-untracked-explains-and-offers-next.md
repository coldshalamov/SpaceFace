# Abandoning your tracked contract explains itself and offers the next choice

`fh2-wayfinding-log-untracked-explains-and-offers-next` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

When the tracked contract is abandoned or fails, replace its stale Track state at the beam head with one line saying it is no longer tracked and why. Offer the nearest active contract as a manual Track choice, never auto-tracking it. If none exists, show the return-to-chart line.

**Files:** `src/ui/screens/missionLog.js`, `src/ui/trackedJob.js`, `src/ui/sim/missionNextAction.js`, `test/wayfinding-log-untracked-explains-and-offers-next.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Abandon the tracked contract from the log and confirm the head line explains untracking while offering another manual Track choice.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
