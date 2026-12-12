# Empty Adventure log shows your next step instead of blank space

`fh2-wayfinding-adventure-log-empty-next-step` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

When no active or recent work exists, fill blank log space with one sentence naming the next step from existing mission data and the chart verb opening its route. Keep it in the current beam, no new recommendation logic. If none projects, show a return-to-chart line.

**Files:** `src/ui/screens/missionLog.js`, `src/ui/trackedJob.js`, `src/ui/sim/missionNextAction.js`, `test/wayfinding-adventure-log-empty-next-step.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Open Adventure log on a fresh save with no tracked job and confirm one next-step sentence and working chart verb appear.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
