# Feel a heavy tow connect before you pull

`fh2-mix-heavy-tow-attach` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Vary the existing tether latch playback by towed mass so a heavy capture lands lower and fuller than a fighter. This is mass at attach over later strain only. Missing mass data reads as a bare line, and breaks still use the failure snap.

**Files:** `src/audio/masslineInstrument.js`, `src/audio/minimalActionAudio.js`, `src/audio/recipeCaptions.js`, `src/audio/audioSystem.js`, `test/mix-heavy-tow-attach.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Latching a light fighter and a heavy wreck in succession, the heavy latch sounds weighty before any strain creak begins.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
