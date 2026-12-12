# Keep a held beam cut audible in a busy fight

`fh2-mix-beam-loop-priority` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Rank sustained beam loops above ambient and field loops in the loop pool so a held cut is not stolen during a busy fight. This is the player's cut over background machinery. Enemy beams beyond hearing still release, and burst weapons never inherit beam priority.

**Files:** `src/data/audioRecipes.js`, `src/audio/audioSystem.js`, `src/audio/voiceBudget.js`, `test/mix-beam-loop-priority.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Watching a beam sweep across rock, its uninterrupted drone stops the instant the emitter dies or loses its target clearly.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
