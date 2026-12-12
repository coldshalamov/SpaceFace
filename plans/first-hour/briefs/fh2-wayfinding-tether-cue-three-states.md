# Tether cue distinguishes latched, throw ready, and cut free

`fh2-wayfinding-tether-cue-three-states` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Use the existing tow prompt to separate a latched rope, the launch window and the instant of a real cut. The prompt follows the live action binding. Never imply that a launch requires perfect timing.

**Files:** `src/ui/stuckTowPrompt.js`, `src/ui/towlineTablePrompt.js`, `src/ui/masslineHud.js`, `test/wayfinding-tether-cue-three-states.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Latch cargo without throwing, then trigger stuck tow, and confirm cue progresses Latched, Throw ready, Cut free appropriately.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
