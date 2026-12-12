# Contract progress in log gains readable count beside its dial

`fh2-wayfinding-log-progress-fraction-words` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Beside each contract progress dial, print the plain progress fraction the dial already encodes, such as three of five, in quiet type. Choice favors legibility over another colour or icon and keeps the dial unchanged. When denominator unknown, show count alone, never an invented total.

**Files:** `src/ui/screens/missionLog.js`, `src/ui/orrery/mission-logLayouts.js`, `src/ui/views/flightInstruments.js`, `test/wayfinding-log-progress-fraction-words.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Open the log during a five-stage contract at stage three and confirm the dial gains a readable three of five label.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
