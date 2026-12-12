# Hear the difference between a rear lock and a head-on lock in mono

`fh2-mix-mono-threat-pitch` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Add a slight pitch drop to rear lockers in threat ear alongside existing muffling, so mono direction survives without stereo pan. This is redundant timbre over pan only. Front lockers keep bright pitch, distant lockers still silence, stereo keeps pan.

**Files:** `src/audio/threatEar.js`, `src/audio/audioSystem.js`, `test/mix-mono-threat-pitch.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

On mono speakers, a locker behind you sounds muffled and low while a frontal locker cuts brightly from ahead.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
