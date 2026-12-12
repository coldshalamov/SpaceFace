# Hear a railgun spool before it fires

`fh2-mix-railgun-spool-ear` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Play the existing railgun recipe as a rising spool at reduced rate while it charges, then release the full recipe on firing. This is pitch climb over a separate charge alarm. A cancelled or dry charge sags flat and ends without the release body.

**Files:** `src/data/audioRecipes.js`, `src/audio/audioSystem.js`, `src/audio/minimalActionAudio.js`, `test/mix-railgun-spool-ear.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Facing a railgun ship, its rising spool warns before the shot and a fizzled charge never sounds like a fired round.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
