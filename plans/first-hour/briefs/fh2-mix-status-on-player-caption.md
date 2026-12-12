# Know when burning or goo is on your hull

`fh2-mix-status-on-player-caption` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Caption first application of burning or goo status on the player ship from its existing status loop admission. This is hull danger naming over loop-only warning. Reapplication while active does not repeat the caption, and expiry stops the loop cleanly.

**Files:** `src/audio/bombAudio.js`, `src/audio/recipeCaptions.js`, `src/audio/combatFeedbackEar.js`, `src/audio/audioSystem.js`, `test/mix-status-on-player-caption.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Thermite ignites your hull behind you, the burn loop and its caption arrive together once, then neither nags while burning persists.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
