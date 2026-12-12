# Hear a reel finish instead of breaking

`fh2-mix-reel-complete-click` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

End a completed reel with the existing hitch latch click after the reel whine falls silent. This is completion as a mechanical seat over a generic confirm. A break, cut or lost target keeps its own voice and never borrows the completion click.

**Files:** `src/audio/masslineInstrument.js`, `src/audio/combatVerbCues.js`, `src/audio/minimalActionAudio.js`, `src/audio/audioSystem.js`, `test/mix-reel-complete-click.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Reeling a wreck home, the whine settles into a latch click, while a snapped line during the same reel never plays it.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
