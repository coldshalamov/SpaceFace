# Overheated guns count down seconds in plain words

`fh2-wayfinding-weapon-overheat-seconds-wording` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

When weapon heat locks firing, print Overheated with seconds remaining from the existing lock timer beside the heat read. Choice turns a silent dead trigger into a recoverable wait pilots can plan around. If weapons differ, keep aggregate wording, never naming one.

**Files:** `src/ui/weaponHeat.js`, `src/ui/weaponClips.js`, `src/ui/views/flightInstruments.js`, `test/wayfinding-weapon-overheat-seconds-wording.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Overheat your guns until lockout and confirm HUD counts down seconds beside Overheated until firing resumes.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
