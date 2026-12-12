# Know a gate from a wormhole before you enter

`fh2-mix-gate-caption-entry` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Caption the nearest gate or wormhole once on entering its hearing radius, using the planner's existing kind decision. This is place naming over repeated hum captions. Combat ducking never removes that first caption, and leaving and re-entering respects the visit gap.

**Files:** `src/audio/gateThroatVoice.js`, `src/audio/audioSystem.js`, `src/audio/recipeCaptions.js`, `test/mix-gate-caption-entry.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Approaching two similar mouths, the climbing gate and sagging wormhole each name themselves once before you commit to a jump.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
