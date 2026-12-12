# Hear which enemy gun is firing behind you

`fh2-mix-offscreen-gun-direction` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Route each locking ship's firing through its own existing weapon recipe at its bearing, quieter than your own gun. Source truth beats a generic warning tone. Unknown weapons or a full voice pool drop the shot and keep only the lock hum.

**Files:** `src/audio/threatEar.js`, `src/audio/audioSystem.js`, `src/audio/hitVoice.js`, `src/audio/voiceBudget.js`, `test/mix-offscreen-gun-direction.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In a fight with the shooter behind you, pulse clicks and cannon thumps arrive from opposite sides without captions or markers.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
