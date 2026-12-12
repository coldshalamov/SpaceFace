# Hear a champion change phase when it turns on you

`fh2-mix-champion-phase-change` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Reuse the champion arrival horn at a lower rate for later phase changes, keeping arrival reserved for the entrance. This is same beast, wounded voice over a new sting. Repeated phase receipts for one cast stay deduped, and a dead champion never announces again.

**Files:** `src/audio/recipeCaptions.js`, `src/audio/audioSystem.js`, `src/audio/cuePriorityBus.js`, `test/mix-champion-phase-change.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

When a champion survives into its next phase behind cover, the lowered horn warns you before it reappears.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
