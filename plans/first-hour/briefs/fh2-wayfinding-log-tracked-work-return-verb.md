# Log offers one tap back to your tracked contract

`fh2-wayfinding-log-tracked-work-return-verb` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Add a Return to tracked work verb at the log beam head whenever the tracked contract sits below the fold. It scrolls to the chosen node and restores its reading without retracking. If that contract ended since opening, land on its settled receipt or hide the verb.

**Files:** `src/ui/screens/missionLog.js`, `src/ui/orrery/mission-logLayouts.js`, `src/ui/trackedJob.js`, `test/wayfinding-log-tracked-work-return-verb.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Track a contract, scroll past it in the log, tap Return to tracked work, and confirm its node and reading reappear focused.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
