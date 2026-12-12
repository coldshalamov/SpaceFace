# Read why an action was refused when sound is off

`fh2-mix-refusal-caption-muted` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Emit the existing ammo-versus-target refusal captions on the caption floor even when UI blips are muted or sound is off. This is reason text over denial loudness. Generic refusals keep the short caption, repeated attempts respect the admission gap, and successes never inherit a refusal caption.

**Files:** `src/audio/combatVerbCues.js`, `src/audio/recipeCaptions.js`, `src/audio/minimalActionAudio.js`, `src/audio/audioSystem.js`, `test/mix-refusal-caption-muted.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Clicking an empty gun sounds empty-magazine dry, clicking without a lock sounds targetless, and neither is mistaken.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
