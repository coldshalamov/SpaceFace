# Tell shield, armor and hull hits apart by ear

`fh2-mix-self-hit-layer-read` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

When damage lands on your ship, admit only the dominant layer recipe and briefly duck your engine and weapon loops. This is layer truth over a louder hit. A shield break uses its collapse voice alone, and repeat hits inside the admission gap stay silent.

**Files:** `src/audio/hitVoice.js`, `src/audio/cuePriorityBus.js`, `src/audio/audioSystem.js`, `test/mix-self-hit-layer-read.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

While firing forward, sustained shield taps, armor cracks and hull groans remain distinct and no tick masks a shield collapse.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
