# Hear the boss fall before the round clears

`fh2-mix-boss-death-order` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Sequence the existing boss-down sting ahead of round-clear so the kill owns the silence first. This is aftermath order over simultaneous celebration. If you die with the boss, the death sting wins and the round-clear voice is suppressed.

**Files:** `src/audio/recipeCaptions.js`, `src/audio/cuePriorityBus.js`, `src/audio/combatVerbCues.js`, `src/audio/audioSystem.js`, `test/mix-boss-death-order.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

On the killing blow, the boss fall lands alone, then silence opens before the round-clear chord announces the next hand.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
