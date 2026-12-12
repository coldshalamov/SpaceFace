# Tell a curious scan from a hostile lock warning

`fh2-mix-scan-warning-grades` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Keep curious scans as a soft positional chirp and hostile spot warnings as the existing non-positional alert sting. This is urgency placement over volume. A pack horn retains its own long voice, and repeated curious scans from one ship decay instead of chaining alerts.

**Files:** `src/data/audioRecipes.js`, `src/audio/audioSystem.js`, `src/audio/recipeCaptions.js`, `test/mix-scan-warning-grades.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

A passing patrol sounds merely curious, then a hostile spot sting cuts across unrelated engine noise without ambiguity.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
