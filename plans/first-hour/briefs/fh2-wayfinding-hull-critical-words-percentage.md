# Low hull gains plain percentage and Hull critical words

`fh2-wayfinding-hull-critical-words-percentage` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Under the hull instrument, print a plain hull percentage and, below the existing low band, the words Hull critical. Choice gives damage a readable severity instead of shape alone. Shield-only swings never trigger the hull words, and at full hull the percentage reads one hundred without alarm styling.

**Files:** `src/ui/views/hullIntegrity.js`, `src/ui/views/hullIntegrityStyles.js`, `src/ui/screens/stageHull.js`, `test/wayfinding-hull-critical-words-percentage.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Take hull to low band in flight and confirm instrument shows percentage plus Hull critical words, shield swings aside.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
