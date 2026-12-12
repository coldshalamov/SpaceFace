# Hear reinforcements called in from a flank

`fh2-mix-pack-call-direction` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Play the existing pack-call horn from its caller so reinforcements are located by ear before they arrive. This is caller direction over a flat alarm. Nearby callers are deduped per call, and the horn never repeats while that caller is already summoning.

**Files:** `src/data/audioRecipes.js`, `src/audio/threatEar.js`, `src/audio/recipeCaptions.js`, `src/audio/audioSystem.js`, `test/mix-pack-call-direction.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Behind a rock, one horn swells from the left flank and a second caller does not stack another horn over it.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
