# Hear a returning mass before it crosses the cockpit

`fh2-mix-gyre-ball-approach` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Drive one returning-mass voice from the nearest threatening launched body with positive closing speed. A receding load releases its voice. Keep the pitch cue readable in mono.

**Files:** `src/audio/fieldAudio.js`, `src/audio/hitVoice.js`, `src/audio/massAwareSound.js`, `src/audio/audioSystem.js`, `test/mix-gyre-ball-approach.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Launch a heavy through the gravity pocket and turn away. Its approach rises once on the way back, then recedes.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
